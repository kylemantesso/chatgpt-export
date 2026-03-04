/**
 * Converts a ChatGPT conversation JSON object into a Markdown string.
 * Returns { markdown, fileRefs } where fileRefs is an array of
 * { fileId, originalName, localPath } to download.
 */
function conversationToMarkdown(conversation) {
  const mdLog = (...args) => console.log("[GPT-Export MD]", ...args);

  const title = conversation.title || "Untitled";
  const createTime = conversation.create_time
    ? new Date(conversation.create_time * 1000).toISOString().split("T")[0]
    : "unknown date";

  mdLog(`Converting: "${title}" (created ${createTime})`);

  let md = `# ${title}\n\n*Created: ${createTime}*\n\n---\n\n`;

  const mapping = conversation.mapping || {};
  const ordered = buildLinearOrder(mapping);
  const fileRefs = [];
  const seenFileIds = new Set();
  let messageCount = 0;

  mdLog(`  ${Object.keys(mapping).length} nodes in mapping, ${ordered.length} in linear order`);

  for (const nodeId of ordered) {
    const node = mapping[nodeId];
    const message = node?.message;
    if (!message || !message.content) continue;

    const role = message.author?.role;
    if (role !== "user" && role !== "assistant" && role !== "system" && role !== "tool") continue;

    try {
      const { text, files } = extractTextAndFiles(message, seenFileIds);
      fileRefs.push(...files);

      if (!text.trim()) continue;

      messageCount++;
      const label = formatRole(role);
      md += `## ${label}\n\n${text}\n\n---\n\n`;
    } catch (err) {
      console.error("[GPT-Export MD] Error processing message node:", nodeId, err);
    }
  }

  mdLog(`  Result: ${messageCount} messages, ${fileRefs.length} file refs, ${md.length} chars`);
  return { markdown: md, fileRefs };
}

function buildLinearOrder(mapping) {
  let rootId = null;
  for (const [id, node] of Object.entries(mapping)) {
    if (!node.parent) {
      rootId = id;
      break;
    }
  }
  if (!rootId) return Object.keys(mapping);

  const order = [];
  let current = rootId;
  while (current) {
    order.push(current);
    const children = mapping[current]?.children;
    current = children && children.length > 0 ? children[children.length - 1] : null;
  }
  return order;
}

function extractTextAndFiles(message, seenFileIds) {
  const content = message.content;
  const files = [];

  if (!content.parts) {
    return { text: "", files };
  }

  const attachments = message.metadata?.attachments || [];

  for (const att of attachments) {
    const fileId = att.id;
    if (fileId && !seenFileIds.has(fileId)) {
      seenFileIds.add(fileId);
      const name = att.name || `attachment-${fileId}`;
      files.push({
        fileId,
        originalName: name,
        localPath: `files/${sanitizeFilename(name)}`,
        fallbackUrl: att.download_url || att.url || null,
      });
    }
  }

  const textParts = content.parts.map((part) => {
    if (typeof part === "string") return part;
    if (part?.text) return part.text;

    if (part?.content_type === "image_asset_pointer") {
      return processImagePart(part, files, seenFileIds);
    }

    if (part?.content_type === "multimodal_text" && Array.isArray(part.parts)) {
      return part.parts
        .map((sub) => {
          if (typeof sub === "string") return sub;
          if (sub?.content_type === "image_asset_pointer") {
            return processImagePart(sub, files, seenFileIds);
          }
          return "";
        })
        .join("\n");
    }

    return "";
  });

  return { text: textParts.join("\n"), files };
}

function stripPointerScheme(pointer) {
  return (pointer || "")
    .replace(/^file-service:\/\//, "")
    .replace(/^sediment:\/\//, "")
    .replace(/^blob:/, "");
}

function processImagePart(part, files, seenFileIds) {
  const pointer = part.asset_pointer || "";
  const fileId = stripPointerScheme(pointer);
  if (!fileId || seenFileIds.has(fileId)) {
    const shortId = fileId ? fileId.slice(0, 12) : "unknown";
    return `![image](files/image-${shortId}.png)`;
  }

  seenFileIds.add(fileId);
  const dallePrompt = part.metadata?.dalle?.prompt;
  const ext = guessImageExt(part);
  const shortId = fileId.replace(/^file-/, "").slice(0, 12);
  const name = dallePrompt
    ? `${sanitizeFilename(dallePrompt).slice(0, 60)}-${shortId}${ext}`
    : `image-${shortId}${ext}`;

  const fallbackUrl =
    part.metadata?.dalle?.url ||
    part.metadata?.url ||
    part.url ||
    null;

  files.push({
    fileId,
    originalName: name,
    localPath: `files/${name}`,
    fallbackUrl,
  });

  return `![${dallePrompt || "image"}](files/${name})`;
}

function guessImageExt(part) {
  const meta = part?.metadata || part || {};
  const mime =
    meta.dalle?.content_type ||
    meta.content_type ||
    part?.content_type ||
    meta.mime_type ||
    "";
  if (mime.includes("webp")) return ".webp";
  if (mime.includes("jpeg") || mime.includes("jpg")) return ".jpg";
  if (mime.includes("gif")) return ".gif";
  if (mime.includes("svg")) return ".svg";
  return ".png";
}

function formatRole(role) {
  switch (role) {
    case "user":
      return "User";
    case "assistant":
      return "Assistant";
    case "system":
      return "System";
    case "tool":
      return "Tool";
    default:
      return role;
  }
}

function sanitizeFilename(name) {
  return name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

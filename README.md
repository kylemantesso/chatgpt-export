# ChatGPT Export

Chrome extension that exports all your ChatGPT conversations to Markdown files, bundled as a `.zip` download.

## Install

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** (toggle in the top-right)
3. Click **Load unpacked** and select this folder (`gpt-export/`)
4. Navigate to [chatgpt.com](https://chatgpt.com/) and make sure you're logged in

## Usage

1. While on chatgpt.com, click the **ChatGPT Export** extension icon in the toolbar
2. Click **Export All Conversations**
3. Wait for the progress bar to complete — a `.zip` file will download automatically
4. Extract the zip to find one `.md` file per conversation

## How It Works

- Uses ChatGPT's internal backend API (`/backend-api/conversations`) with your existing session cookies
- Fetches conversation list, then downloads each conversation's full data
- Converts each conversation into clean Markdown with user/assistant labels
- Packs everything into a zip file (no external dependencies)

## File Structure

```
gpt-export/
├── manifest.json    # Chrome extension manifest (MV3)
├── popup.html       # Extension popup UI
├── popup.css        # Popup styles
├── popup.js         # Popup logic + progress handling
├── content.js       # Content script — API calls + zip generation
├── markdown.js      # Conversation-to-Markdown converter
├── icons/           # Extension icons
└── README.md
```

## Notes

- Rate-limited with a 350ms delay between API calls to avoid hitting ChatGPT rate limits
- Conversations with errors are skipped gracefully
- Filenames are sanitized and truncated to 120 characters

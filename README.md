# Nomanotes for Obsidian

AI chat, active recall and practice questions for your notes, using your own AI provider.

- **Chat**: ask about the open note in the right sidebar.
- **Recall**: write what you remember; each idea is graded covered, partial, missing or misconception, and the next recall date goes into the note's frontmatter (`nomanotes-due`).
- **Questions**: generate single choice, multiple choice and open questions, answer them, and check. Open answers are graded by the model.
- **Saved in your vault**: everything goes under one folder, `Nomanotes/` by default: `Chats/` (editable chat threads), `Recalls/<Note>/<date>-session-N/attempt-N.md` and `Questions/<Note>/<date>-set-N.md`. The Recall screen reads its history from plugin data, so editing an attempt note never changes it.
- **Notes due for recall**: command palette list of notes whose `nomanotes-due` is today or earlier.

## Install

Unzip `nomanotes.zip` into `<vault>/.obsidian/plugins/`, so the files sit in `.obsidian/plugins/nomanotes/`, then enable **Nomanotes** under Settings → Community plugins.

Optional theme: unzip `nomanotes-theme.zip` into `<vault>/.obsidian/themes/` and pick **Nomanotes** under Settings → Appearance.

## Providers

Pick a provider under Settings → Nomanotes and paste your key; the base URL and a default model fill in:

OpenRouter, OpenAI, Anthropic, Google Gemini, Groq, Mistral, DeepSeek, xAI, Together AI, Ollama, LM Studio, or Custom for any other OpenAI-compatible endpoint.

The key is stored in the plugin's `data.json` inside your vault and sent only to the base URL you set.

## Develop

```bash
npm ci
npm run dev       # watch build to main.js
npm test
npm run package   # dist/nomanotes.zip and dist/nomanotes-theme.zip
```

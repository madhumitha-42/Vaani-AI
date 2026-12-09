# Vaani AI – Personal Voice Assistant (Tamil + English)

A web-based AI assistant with voice input, spoken answers, live web search with real source links, and saved chat history. Works on desktop and phone screens.

- **Backend:** Python + FastAPI (`app.py`)
- **Frontend:** HTML, CSS, JavaScript (`static/` folder)
- **AI answers:** Google Gemini API (free tier available)
- **Web search:** Tavily Search API (free plan available)

## Folder structure

```
voice-ai-assistant/
├── app.py              <- backend (Python)
├── requirements.txt    <- list of Python packages
├── .env.example        <- template for your secret keys
├── .env                <- YOUR keys (you create this; never share it)
├── .gitignore          <- keeps .env out of GitHub
├── README.md           <- this file
└── static/
    ├── index.html      <- page structure
    ├── style.css       <- design (dark theme, mobile friendly)
    └── app.js          <- chat, history, voice logic
```

## Step 1 – Install the tools (one time)

1. **Python 3.10 or newer:** download from https://www.python.org/downloads/ . During install, tick **"Add python.exe to PATH"**.
2. **VS Code:** https://code.visualstudio.com/
3. **Google Chrome or Microsoft Edge** (needed for voice input).

## Step 2 – Open the project in VS Code

1. Unzip `voice-ai-assistant.zip`.
2. VS Code → **File → Open Folder** → choose the `voice-ai-assistant` folder.
3. Open the terminal: **Terminal → New Terminal**.

## Step 3 – Get your API keys

**Gemini key (the AI brain)**
1. Go to https://aistudio.google.com/apikey and sign in with Google.
2. Click **Create API key** and copy it.

**Tavily key (web search)**
1. Go to https://app.tavily.com and sign up.
2. Copy your API key from the dashboard (starts with `tvly-`).

## Step 4 – Put the keys in `.env`

In the VS Code terminal:

```
copy .env.example .env
```

Open the new `.env` file and paste your keys after the `=` signs, with no spaces or quotes:

```
GEMINI_API_KEY=AIza...your key...
TAVILY_API_KEY=tvly-...your key...
GEMINI_MODEL=gemini-3.5-flash
```

Save the file (Ctrl+S).

## Step 5 – Install and run

In the terminal, one line at a time:

```
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
python -m uvicorn app:app --reload
```

(If PowerShell blocks `activate`, run `Set-ExecutionPolicy -Scope Process Bypass` once, then try again.)

Open **http://127.0.0.1:8000** in Chrome or Edge. To stop the app, press Ctrl+C in the terminal.

Next time you only need: `venv\Scripts\activate` then `python -m uvicorn app:app --reload`.

## How to use

- Type a question and press Enter, or tap **🎤** and speak. It sends automatically when you stop talking.
- **EN / தமிழ்** switches the voice language and the reply language.
- **🌐 Search** ON = answers use live web results and show source links. OFF = AI knowledge only.
- **🔊 Voice** ON = answers are read aloud. Use **🔊 Listen** under any answer to replay it.
- The left menu (☰ on phones) keeps your old chats. They are stored in your browser only.

## Using it on your phone

- Resize the desktop browser window narrow to see the phone layout.
- To open it from a phone on the same Wi-Fi, run `python -m uvicorn app:app --host 0.0.0.0` and visit `http://YOUR-PC-IP:8000`. Typing works, but **voice input needs HTTPS**, which browsers only allow on `localhost` or a secure website. To use voice on a phone, deploy the project to a host such as Render.

## Troubleshooting

| Problem | Fix |
|---|---|
| Red banner: key missing | Check `.env` is saved, in the same folder as `app.py`, then restart the app |
| "model was not found" | Open Google AI Studio, pick a model you can use, put its name in `GEMINI_MODEL` in `.env`, restart |
| Mic does nothing | Use Chrome or Edge; allow the microphone (lock icon in the address bar) |
| No Tamil voice | Windows Settings → Time & language → Speech → add Tamil voices (or use Chrome/Edge on Android) |
| "Too many requests" | Free plans have limits. Wait a minute |
| `python` not found | Reinstall Python and tick "Add to PATH" |

## Security notes

- API keys stay in `.env` on your computer and are only used by the Python backend. The browser never sees them.
- Never upload `.env` to GitHub (`.gitignore` already blocks it).

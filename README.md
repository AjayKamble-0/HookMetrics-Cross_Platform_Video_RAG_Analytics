# HookMetrics Cross Platform Video RAG Analytics

A full-stack RAG dashboard and chatbot that analyzes and compares performance metrics, metadata, and video transcripts across multiple social media platforms (YouTube, Instagram Reels, TikTok, Twitter/X, or direct media uploads). 

## 🚀 Key Features

1. **Universal Scraper & Downloader**: Natively extracts metadata (likes, views, comments, creator, follower count, tags, upload date, duration) and media files using `yt-dlp` and `youtube-transcript-api`.
2. **Multimodal Transcription Pipeline**: Automatically transcribes scraped media using Google Gemini or OpenAI Whisper, converting audio to structured transcripts.
3. **State-of-the-Art RAG Orchestration**: Chunk, embed, and index transcript chunks in an in-memory/persistent Chroma Vector DB tagged by video.
4. **Dynamic Side-by-Side Analytics**: Visualizes metadata cards showing calculated engagement rates ($ER = \frac{\text{likes} + \text{comments}}{\text{views}} \times 100$) and performance winners.
5. **Streaming Chat Interface**: Supports stateful conversations, streams RAG answers word-by-word, and returns citations to exact retrieved chunks.
6. **Robust Manual Fallback Modals**: Toggles to import custom metrics and transcripts in case social platforms block the server's IP.

---

## 🛠️ Architecture & Tech Stack

- **Frontend**: React + Vite + Vanilla CSS layout (glassmorphism design system)
- **Backend**: FastAPI (Python)
- **Orchestration**: LangChain (RunnableWithMessageHistory + Chroma retriever)
- **Database**: ChromaDB (Embedded local vector store, $0 cost)
- **LLM / Embeddings**: Google Gemini API or OpenAI API (configurable via settings UI)
- **Transcription**: Google Generative AI / OpenAI Whisper

---

## 💡 Scaling & Cost-Efficiency Analysis (1,000 creators/day)

To scale this to **1,000+ creators per day** at the lowest cost with maximum quality, we made the following engineering decisions:

### 1. Embedded Vector Database vs. Cloud Vector Store
- **Our Approach**: We use ChromaDB running locally inside the backend server process.
- **Why**: Standard cloud vector stores (like Pinecone) charge fixed monthly fees. For individual creator comparison sessions, vectors only need to exist for the duration of the analysis.
- **Cost**: **$0.00**. 
- **Scale Optimization**: By creating scoped session-level collections or utilizing metadata tags (`session_id`), a single embedded instance handles thousands of sessions concurrently without cloud databases.

### 2. Multi-tier Transcription Pipeline
- **Our Approach**: 
  1. Check YouTube native transcripts first (free, instant).
  2. Fallback to extracting audio and transcribing via Gemini 1.5/2.0 Flash Audio Ingestion (highly generous free tier) or OpenAI Whisper API.
- **Cost**: **$0.00** for native transcripts; less than **$0.005** per minute for APIs.
- **Scale Optimization**: Avoids expensive local GPU instances for Whisper inference while remaining highly reliable.

### 3. Smart Prompt Caching & Metadata Ingestion
- **Our Approach**: Instead of indexing small numeric metadata in the vector database, we feed metrics directly to the RAG Agent's system prompt. Only large transcripts are embedded.
- **Why**: Avoids noisy embedding queries on numeric data and saves embedding API costs.

---

## 💻 Quick Start

### Prerequisites
- Python 3.10+
- Node.js 18+

### Setup

1. **Clone the Repository**
2. **Configure Environment**
   ```bash
   cp .env.example .env
   # Add your GEMINI_API_KEY or OPENAI_API_KEY
   ```

3. **Start Backend**
   ```bash
   cd backend
   python -m venv .venv
   # Windows
   .venv\Scripts\activate
   # Linux/macOS
   source .venv/bin/activate
   
   pip install -r requirements.txt
   python main.py
   ```

4. **Start Frontend**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

5. Access the app at `http://localhost:5173`.

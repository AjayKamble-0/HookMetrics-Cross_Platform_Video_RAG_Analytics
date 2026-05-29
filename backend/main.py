import os
import json
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from typing import Optional, Dict, Any, List
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

from scraper import get_video_info, get_youtube_transcript, extract_youtube_id
from transcription import transcribe_audio
from rag_agent import chunk_and_index_transcript, query_rag_agent

app = FastAPI(title="HookMetrics Cross Platform Video RAG Analytics API")

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class VideoProcessRequest(BaseModel):
    video_a_url: str
    video_b_url: str
    manual_a: Optional[Dict[str, Any]] = None
    manual_b: Optional[Dict[str, Any]] = None
    gemini_key: Optional[str] = None
    openai_key: Optional[str] = None

class ChatMessage(BaseModel):
    role: str
    content: str

class ChatRequest(BaseModel):
    query: str
    video_a_meta: Dict[str, Any]
    video_b_meta: Dict[str, Any]
    chat_history: List[ChatMessage]
    gemini_key: Optional[str] = None
    openai_key: Optional[str] = None

def calculate_engagement(meta: dict) -> float:
    """Helper to calculate engagement rate."""
    views = max(meta.get("views", 1), 1)
    likes = meta.get("likes", 0)
    comments = meta.get("comments", 0)
    return ((likes + comments) / views) * 100

def process_video_source(
    video_id: str,
    url: str,
    manual_data: Optional[Dict[str, Any]],
    gemini_key: str,
    openai_key: str
) -> dict:
    """Helper to scrape/transcribe a video and index its transcript."""
    # Use manual data if provided
    if manual_data and manual_data.get("use_manual", False):
        print(f"Using manual data for Video {video_id}")
        meta = {
            "success": True,
            "video_id": manual_data.get("video_id", f"manual_{video_id}"),
            "title": manual_data.get("title", f"Manual Video {video_id}"),
            "views": int(manual_data.get("views", 0)),
            "likes": int(manual_data.get("likes", 0)),
            "comments": int(manual_data.get("comments", 0)),
            "creator": manual_data.get("creator", "Manual Creator"),
            "follower_count": int(manual_data.get("follower_count", 0)),
            "hashtags": manual_data.get("hashtags", []),
            "upload_date": manual_data.get("upload_date", ""),
            "duration": float(manual_data.get("duration", 0)),
            "platform": manual_data.get("platform", "manual"),
        }
        transcript = manual_data.get("transcript", "")
        # Compute engagement rate
        meta["engagement_rate"] = calculate_engagement(meta)
        
        # Index manual transcript
        chunk_and_index_transcript(video_id, transcript, meta, gemini_key, openai_key)
        return meta

    # Auto mode:
    # 1. Scrape metadata
    print(f"Scraping video {video_id} metadata from {url}...")
    
    # Check if YouTube
    yt_id = extract_youtube_id(url)
    transcript = ""
    
    if yt_id:
        # YouTube native transcript check (faster, zero cost)
        transcript = get_youtube_transcript(yt_id)
        
    info = get_video_info(url, download_audio=(not transcript))
    
    if not info.get("success", False):
        raise HTTPException(
            status_code=400, 
            detail=f"Failed to process Video {video_id}: {info.get('error', 'Unknown extraction error')}"
        )
        
    # If no transcript yet, transcribing downloaded audio
    if not transcript and info.get("audio_path"):
        print(f"Transcribing audio for Video {video_id}...")
        transcript = transcribe_audio(info["audio_path"], gemini_key, openai_key)
        # Clean up audio file after transcribing
        try:
            if os.path.exists(info["audio_path"]):
                os.remove(info["audio_path"])
        except Exception as cleanup_err:
            print(f"Error deleting temp audio: {cleanup_err}")
            
    if not transcript:
        # Fallback empty transcript or default message if transcribing failed
        transcript = "Transcript not available."
        
    info["engagement_rate"] = calculate_engagement(info)
    
    # Index in Chroma DB
    chunk_and_index_transcript(video_id, transcript, info, gemini_key, openai_key)
    
    # Remove temp audio path from response
    if "audio_path" in info:
        del info["audio_path"]
        
    return info

@app.post("/api/process-videos")
async def process_videos(request: VideoProcessRequest):
    # Resolve API keys (prefer request body, fallback to env)
    gemini_key = request.gemini_key or os.getenv("GEMINI_API_KEY")
    openai_key = request.openai_key or os.getenv("OPENAI_API_KEY")
    
    if not gemini_key and not openai_key:
        raise HTTPException(status_code=400, detail="API Key missing. Please provide Gemini or OpenAI API Key.")

    try:
        # Process Video A
        meta_a = process_video_source("A", request.video_a_url, request.manual_a, gemini_key, openai_key)
        # Process Video B
        meta_b = process_video_source("B", request.video_b_url, request.manual_b, gemini_key, openai_key)
        
        return {
            "success": True,
            "video_a": meta_a,
            "video_b": meta_b
        }
    except Exception as e:
        print(f"Error processing videos: {e}")
        error_msg = str(e)
        if "ffmpeg" in error_msg.lower() or "ffprobe" in error_msg.lower():
            error_msg = "FFmpeg / FFprobe is missing on this machine (required for audio transcription fallbacks). Please install FFmpeg (e.g., run 'winget install Gyan.FFmpeg' in PowerShell), or click 'Configure Manual Fallback' next to the video inputs to test the RAG engine immediately."
        raise HTTPException(status_code=500, detail=error_msg)

@app.post("/api/chat")
async def chat_endpoint(request: ChatRequest):
    gemini_key = request.gemini_key or os.getenv("GEMINI_API_KEY")
    openai_key = request.openai_key or os.getenv("OPENAI_API_KEY")
    
    if not gemini_key and not openai_key:
        raise HTTPException(status_code=400, detail="API Key missing. Please provide Gemini or OpenAI API Key.")

    # Convert request chat history schema
    history = [{"role": msg.role, "content": msg.content} for msg in request.chat_history]

    def event_stream():
        generator = query_rag_agent(
            query=request.query,
            video_a_meta=request.video_a_meta,
            video_b_meta=request.video_b_meta,
            chat_history=history,
            gemini_key=gemini_key,
            openai_key=openai_key
        )
        for chunk in generator:
            yield f"data: {json.dumps(chunk)}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)

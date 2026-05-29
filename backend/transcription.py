import os
from openai import OpenAI
import google.generativeai as genai

def transcribe_audio_gemini(audio_path: str, api_key: str) -> str:
    """Transcribe audio using Google Gemini API."""
    try:
        genai.configure(api_key=api_key)
        print(f"Uploading file {audio_path} to Gemini...")
        audio_file = genai.upload_file(path=audio_path)
        
        # Use gemini-1.5-flash which is fast and supports audio multimodal input
        model = genai.GenerativeModel("gemini-1.5-flash")
        print("Requesting transcription from Gemini...")
        response = model.generate_content([
            audio_file, 
            "Provide a clean and precise transcript of the audio. Do not include speaker labels or timestamps, just the transcript text."
        ])
        
        # Clean up file from Gemini servers
        try:
            audio_file.delete()
        except Exception as cleanup_err:
            print(f"Error cleaning up Gemini file: {cleanup_err}")
            
        return response.text
    except Exception as e:
        print(f"Gemini transcription failed: {e}")
        return ""

def transcribe_audio_openai(audio_path: str, api_key: str) -> str:
    """Transcribe audio using OpenAI Whisper API."""
    try:
        client = OpenAI(api_key=api_key)
        with open(audio_path, "rb") as audio_file:
            transcript = client.audio.transcriptions.create(
                model="whisper-1",
                file=audio_file,
                response_format="text"
            )
        return transcript
    except Exception as e:
        print(f"OpenAI transcription failed: {e}")
        return ""

def transcribe_audio(audio_path: str, gemini_key: str = None, openai_key: str = None) -> str:
    """Generic transcription entry point supporting Gemini and OpenAI."""
    if not audio_path or not os.path.exists(audio_path):
        return "Audio file not found."
    
    # Try Gemini first as it's the most cost-effective / standard for this template
    if gemini_key:
        transcript = transcribe_audio_gemini(audio_path, gemini_key)
        if transcript:
            return transcript
            
    # Try OpenAI
    if openai_key:
        transcript = transcribe_audio_openai(audio_path, openai_key)
        if transcript:
            return transcript
            
    return ""

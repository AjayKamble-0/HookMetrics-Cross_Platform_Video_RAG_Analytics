import os
import re
import yt_dlp
from youtube_transcript_api import YouTubeTranscriptApi
from youtube_transcript_api._errors import NoTranscriptFound, TranscriptsDisabled

def extract_youtube_id(url: str) -> str:
    """Extract YouTube Video ID from URL."""
    pattern = r'(?:https?://)?(?:www\.)?(?:youtube\.com/(?:watch\?v=|embed/|v/|shorts/)|youtu\.be/)([\w-]+)'
    match = re.search(pattern, url)
    return match.group(1) if match else ""

def get_youtube_transcript(video_id: str) -> str:
    """Fetch transcript for a YouTube video."""
    try:
        transcript_list = YouTubeTranscriptApi.get_transcript(video_id)
        transcript_text = " ".join([item['text'] for item in transcript_list])
        return transcript_text
    except Exception as e:
        print(f"Error fetching native transcript: {e}")
        return ""

def get_video_info(url: str, download_audio: bool = False, output_dir: str = "temp_audio") -> dict:
    """
    Scrape video metadata and download audio for transcription if requested.
    Uses yt-dlp which supports YouTube, Instagram Reels, TikTok, and other platforms.
    """
    ydl_opts = {
        'format': 'bestaudio/best',
        'quiet': True,
        'no_warnings': True,
        'extract_flat': False,
    }
    
    if download_audio:
        os.makedirs(output_dir, exist_ok=True)
        ydl_opts.update({
            'outtmpl': os.path.join(output_dir, '%(id)s.%(ext)s'),
            'postprocessors': [{
                'key': 'FFmpegExtractAudio',
                'preferredcodec': 'mp3',
                'preferredquality': '192',
            }],
        })

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        try:
            info = ydl.extract_info(url, download=download_audio)
            
            # Extract common metadata fields
            video_id = info.get("id", "")
            title = info.get("title", "Unknown Title")
            views = info.get("view_count") or info.get("play_count") or 0
            likes = info.get("like_count") or 0
            comments = info.get("comment_count") or 0
            creator = info.get("uploader") or info.get("creator") or info.get("channel") or "Unknown Creator"
            
            # Follower count (sometimes available for channels/users in yt-dlp)
            follower_count = info.get("channel_follower_count") or info.get("subscribers") or 0
            
            # Tags / Hashtags
            tags = info.get("tags") or []
            hashtags = [tag for tag in tags if tag]
            if not hashtags and info.get("description"):
                # fallback regex for hashtags in description
                hashtags = re.findall(r'#\w+', info.get("description"))
                
            upload_date = info.get("upload_date", "")
            if upload_date and len(upload_date) == 8:
                # Format YYYYMMDD to YYYY-MM-DD
                upload_date = f"{upload_date[:4]}-{upload_date[4:6]}-{upload_date[6:]}"
                
            duration = info.get("duration") or 0
            
            audio_path = ""
            if download_audio:
                # yt-dlp converts the downloaded file to mp3, the name will be output_dir/video_id.mp3
                audio_path = os.path.join(output_dir, f"{video_id}.mp3")
                if not os.path.exists(audio_path):
                    # Check other possible extensions just in case
                    for f in os.listdir(output_dir):
                        if f.startswith(video_id):
                            audio_path = os.path.join(output_dir, f)
                            break
            
            return {
                "success": True,
                "video_id": video_id,
                "title": title,
                "views": int(views),
                "likes": int(likes),
                "comments": int(comments),
                "creator": creator,
                "follower_count": int(follower_count),
                "hashtags": hashtags,
                "upload_date": upload_date,
                "duration": float(duration),
                "audio_path": audio_path,
                "platform": "youtube" if "youtube.com" in url or "youtu.be" in url else "other"
            }
        except Exception as e:
            print(f"Error scraping video info: {e}")
            return {
                "success": False,
                "error": str(e)
            }

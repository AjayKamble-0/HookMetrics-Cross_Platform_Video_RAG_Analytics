import os
from typing import List, Dict, Any, Generator
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_community.vectorstores import Chroma
from langchain_google_genai import GoogleGenerativeAIEmbeddings, ChatGoogleGenerativeAI
from langchain_openai import OpenAIEmbeddings, ChatOpenAI
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_core.messages import HumanMessage, AIMessage, SystemMessage
from langchain_core.runnables import RunnablePassthrough
from langchain_core.output_parsers import StrOutputParser

# In-memory storage for session memory and vector stores
# In a production app, this would be backed by database tables, but for a single session / multi-creator app
# we can instantiate chroma per user session or use a single Chroma instance with session_id metadata.
# We will create a persistent Chroma DB client for simplicity, stored in a folder 'chroma_db'.
CHROMA_PATH = "chroma_db"

def get_embeddings_model(gemini_key: str = None, openai_key: str = None):
    """Retrieve embeddings model based on available keys."""
    if gemini_key:
        return GoogleGenerativeAIEmbeddings(model="models/text-embedding-004", google_api_key=gemini_key)
    elif openai_key:
        return OpenAIEmbeddings(openai_api_key=openai_key)
    else:
        # Fallback to local HuggingFace embeddings via LangChain community
        from langchain_community.embeddings import HuggingFaceEmbeddings
        return HuggingFaceEmbeddings(model_name="all-MiniLM-L6-v2")

def get_llm(gemini_key: str = None, openai_key: str = None, streaming: bool = True):
    """Retrieve Chat LLM based on available keys."""
    if gemini_key:
        return ChatGoogleGenerativeAI(
            model="gemini-1.5-flash", 
            google_api_key=gemini_key, 
            streaming=streaming,
            temperature=0.3
        )
    elif openai_key:
        return ChatOpenAI(
            model="gpt-4o-mini", 
            openai_api_key=openai_key, 
            streaming=streaming,
            temperature=0.3
        )
    else:
        raise ValueError("Either Google Gemini or OpenAI API Key must be provided.")

def chunk_and_index_transcript(
    video_id: str, 
    transcript: str, 
    metadata: Dict[str, Any],
    gemini_key: str = None,
    openai_key: str = None
):
    """Chunk transcript and index into Chroma vector database, tagged with video_id (A or B)."""
    if not transcript or len(transcript.strip()) == 0:
        return
        
    text_splitter = RecursiveCharacterTextSplitter(chunk_size=500, chunk_overlap=100)
    chunks = text_splitter.split_text(transcript)
    
    embeddings = get_embeddings_model(gemini_key, openai_key)
    
    # Store documents
    metadatas = []
    for i, _ in enumerate(chunks):
        chunk_meta = {
            "video_id": video_id,
            "chunk_index": i,
            "title": metadata.get("title", "Unknown"),
            "creator": metadata.get("creator", "Unknown"),
            "platform": metadata.get("platform", "Unknown")
        }
        metadatas.append(chunk_meta)
        
    # Re-initialize or load existing vector store
    vector_store = Chroma(
        persist_directory=CHROMA_PATH, 
        embedding_function=embeddings,
        collection_name="video_transcripts"
    )
    
    # Delete existing entries for this video_id first to avoid duplication
    try:
        vector_store.delete(where={"video_id": video_id})
    except Exception as e:
        print(f"No existing vectors to delete for {video_id}: {e}")
        
    vector_store.add_texts(texts=chunks, metadatas=metadatas)

def query_rag_agent(
    query: str,
    video_a_meta: Dict[str, Any],
    video_b_meta: Dict[str, Any],
    chat_history: List[Dict[str, str]],
    gemini_key: str = None,
    openai_key: str = None
) -> Generator[Dict[str, Any], None, None]:
    """
    RAG query executor. Retrieves context from ChromaDB, formats the comparison prompt,
    merges session-level memory, and streams the response tokens along with retrieved source citations.
    """
    embeddings = get_embeddings_model(gemini_key, openai_key)
    vector_store = Chroma(
        persist_directory=CHROMA_PATH, 
        embedding_function=embeddings,
        collection_name="video_transcripts"
    )
    
    # Retrieve documents relevant to the query
    retriever = vector_store.as_retriever(search_kwargs={"k": 6})
    docs = retriever.invoke(query)
    
    # Build citation list
    citations = []
    for doc in docs:
        citations.append({
            "video_id": doc.metadata.get("video_id"),
            "content": doc.page_content,
            "title": doc.metadata.get("title"),
            "chunk_index": doc.metadata.get("chunk_index")
        })
        
    # Construct context string from retrieved docs
    context_str = ""
    for doc in docs:
        video_label = "Video A" if doc.metadata.get("video_id") == "A" else "Video B"
        context_str += f"\n--- Source: {video_label} ({doc.metadata.get('title')}) ---\n{doc.page_content}\n"
        
    # Format video metadata overview
    def format_meta(v_id: str, meta: Dict[str, Any]) -> str:
        if not meta or not meta.get("success", False):
            return f"Video {v_id}: Metadata not available."
        
        er = (meta.get("likes", 0) + meta.get("comments", 0)) / max(meta.get("views", 1), 1) * 100
        return f"""Video {v_id} Metrics:
- Platform: {meta.get('platform', 'Unknown')}
- Title: {meta.get('title')}
- Creator: {meta.get('creator')} (Follower count: {meta.get('follower_count', 0)})
- Views: {meta.get('views', 0)}
- Likes: {meta.get('likes', 0)}
- Comments: {meta.get('comments', 0)}
- Engagement Rate: {er:.2f}%
- Duration: {meta.get('duration', 0)} seconds
- Upload Date: {meta.get('upload_date', 'Unknown')}
- Hashtags: {', '.join(meta.get('hashtags', []))}"""

    metadata_context = f"{format_meta('A', video_a_meta)}\n\n{format_meta('B', video_b_meta)}"
    
    # Setup prompt
    system_prompt = f"""You are a professional video growth analyst and HookMetrics AI coordinator.
Your goal is to compare two social media videos (Video A and Video B) and answer the user's questions about engagement, hooks, structures, creators, and recommendations.

Here is the exact metadata for both videos:
{metadata_context}

Here is the retrieved transcript chunks context:
{context_str}

Please answer the user's question accurately. 
Rule: Whenever you state facts or details retrieved from the transcript chunks, make sure to reference which video it came from (Video A or Video B).
Maintain a helpful, analytical, and professional tone.
"""

    messages = [SystemMessage(content=system_prompt)]
    
    # Load chat history
    for msg in chat_history:
        if msg.get("role") == "user":
            messages.append(HumanMessage(content=msg.get("content")))
        elif msg.get("role") == "assistant":
            messages.append(AIMessage(content=msg.get("content")))
            
    # Add current query
    messages.append(HumanMessage(content=query))
    
    # Initialize LLM
    try:
        llm = get_llm(gemini_key, openai_key, streaming=True)
    except Exception as llm_err:
        yield {"type": "error", "content": f"LLM Initialization error: {str(llm_err)}"}
        return
        
    # Stream response
    yield {"type": "citations", "citations": citations}
    
    try:
        for chunk in llm.stream(messages):
            yield {"type": "token", "content": chunk.content}
    except Exception as run_err:
        yield {"type": "error", "content": f"LLM execution error: {str(run_err)}"}

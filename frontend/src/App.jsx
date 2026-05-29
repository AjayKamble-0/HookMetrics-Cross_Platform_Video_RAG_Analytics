import React, { useState, useEffect, useRef } from 'react';

function App() {
  const [videoAUrl, setVideoAUrl] = useState('');
  const [videoBUrl, setVideoBUrl] = useState('');
  
  // Custom keys input
  const [geminiKey, setGeminiKey] = useState('');
  const [openaiKey, setOpenaiKey] = useState('');

  // Manual import toggles and data states
  const [showManualA, setShowManualA] = useState(false);
  const [showManualB, setShowManualB] = useState(false);
  
  const [manualAData, setManualAData] = useState({
    use_manual: false,
    title: 'Instagram Reel: 5 Core Habits',
    creator: 'lifestyle_hacks',
    follower_count: '24000',
    views: '120000',
    likes: '8400',
    comments: '450',
    duration: '15',
    upload_date: '2026-05-15',
    hashtags: '#productivity #habits #growth',
    transcript: 'Here are the five core habits that completely changed my life. First, wake up at 5:00 AM. Second, write down your goals. Third, read for 30 minutes. Fourth, exercise daily. Fifth, review your wins before bed. Try these for 30 days and see what happens!'
  });

  const [manualBData, setManualBData] = useState({
    use_manual: false,
    title: 'YouTube Short: My Morning Routine',
    creator: 'alex_growth',
    follower_count: '8500',
    views: '45000',
    likes: '1200',
    comments: '90',
    duration: '22',
    upload_date: '2026-05-20',
    hashtags: '#morningroutine #vlog #productivity',
    transcript: 'If you want to have a successful morning, stop checking your phone as soon as you wake up. Instead, drink a glass of water, do a quick stretch, and read a page of a book. This simple habit stack will multiply your productivity by ten times.'
  });

  // Processing state
  const [isProcessing, setIsProcessing] = useState(false);
  const [processStatus, setProcessStatus] = useState('');
  const [processedData, setProcessedData] = useState(null);

  // Chat states
  const [query, setQuery] = useState('');
  const [chatHistory, setChatHistory] = useState([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [currentStreamedText, setCurrentStreamedText] = useState('');
  const [currentCitations, setCurrentCitations] = useState([]);

  const chatEndRef = useRef(null);

  // Auto-scroll chat to bottom
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory, currentStreamedText]);

  // Load saved keys from localStorage on mount
  useEffect(() => {
    const savedGemini = localStorage.getItem('gemini_api_key') || '';
    const savedOpenai = localStorage.getItem('openai_api_key') || '';
    setGeminiKey(savedGemini);
    setOpenaiKey(savedOpenai);
  }, []);

  const saveKeys = () => {
    localStorage.setItem('gemini_api_key', geminiKey);
    localStorage.setItem('openai_api_key', openaiKey);
    alert('API Keys saved locally!');
  };

  const handleProcessVideos = async (e) => {
    e.preventDefault();
    if (!videoAUrl && !manualAData.use_manual) {
      alert('Please provide a Video A URL or configure manual import');
      return;
    }
    if (!videoBUrl && !manualBData.use_manual) {
      alert('Please provide a Video B URL or configure manual import');
      return;
    }
    // Frontend check is relaxed because keys can be loaded from backend .env
    setIsProcessing(true);
    setProcessStatus('Connecting to backend and analyzing videos...');

    const payload = {
      video_a_url: videoAUrl,
      video_b_url: videoBUrl,
      manual_a: manualAData.use_manual ? { ...manualAData, hashtags: manualAData.hashtags.split(' ').filter(h => h.trim()) } : null,
      manual_b: manualBData.use_manual ? { ...manualBData, hashtags: manualBData.hashtags.split(' ').filter(h => h.trim()) } : null,
      gemini_key: geminiKey || null,
      openai_key: openaiKey || null
    };

    try {
      const response = await fetch('http://localhost:8000/api/process-videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || 'Failed to process videos');
      }

      setProcessedData(data);
      setProcessStatus('');
      
      // Initialize chat with greeting
      setChatHistory([
        {
          role: 'assistant',
          content: `Hi! I've loaded and analyzed both videos. 
- **Video A**: "${data.video_a.title}" (${data.video_a.engagement_rate.toFixed(2)}% ER)
- **Video B**: "${data.video_b.title}" (${data.video_b.engagement_rate.toFixed(2)}% ER)

Ask me anything! You can compare their hooks, analyze the differences in engagement, or suggest improvements.`
        }
      ]);
    } catch (err) {
      alert(err.message);
      setProcessStatus('');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSendQuery = async (e, customQuery = '') => {
    if (e) e.preventDefault();
    const activeQuery = customQuery || query;
    if (!activeQuery.trim()) return;
    if (!processedData) {
      alert('Please process the videos first!');
      return;
    }

    const newUserMessage = { role: 'user', content: activeQuery };
    setChatHistory(prev => [...prev, newUserMessage]);
    setQuery('');
    setIsStreaming(true);
    setCurrentStreamedText('');
    setCurrentCitations([]);

    const payload = {
      query: activeQuery,
      video_a_meta: processedData.video_a,
      video_b_meta: processedData.video_b,
      chat_history: chatHistory,
      gemini_key: geminiKey,
      openai_key: openaiKey
    };

    try {
      const response = await fetch('http://localhost:8000/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        throw new Error('Streaming failed');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() || ''; // Keep partial line in buffer

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const parsed = JSON.parse(line.substring(6));
              if (parsed.type === 'token') {
                setCurrentStreamedText(prev => prev + parsed.content);
              } else if (parsed.type === 'citations') {
                setCurrentCitations(parsed.citations);
              } else if (parsed.type === 'error') {
                setCurrentStreamedText(prev => prev + `\n[Error: ${parsed.content}]`);
              }
            } catch (jsonErr) {
              // Ignore partial or invalid JSON lines
            }
          }
        }
      }

      // Append assistant message once streaming finishes
      setChatHistory(prev => [
        ...prev,
        {
          role: 'assistant',
          content: currentStreamedText || 'Process completed.',
          citations: currentCitations
        }
      ]);
      setCurrentStreamedText('');
      setCurrentCitations([]);
    } catch (err) {
      setChatHistory(prev => [
        ...prev,
        { role: 'assistant', content: `Error: ${err.message}`, isError: true }
      ]);
    } finally {
      setIsStreaming(false);
    }
  };

  const getErBadgeClass = (rate) => {
    if (rate >= 5.0) return 'er-badge er-high';
    if (rate >= 2.0) return 'er-badge er-med';
    return 'er-badge er-low';
  };

  const sampleQuestions = [
    "Why did Video A get more engagement than Video B?",
    "What's the engagement rate of each?",
    "Compare the hooks in the first 5 seconds.",
    "Who's the creator of Video B and what's their follower count?",
    "Suggest improvements for B based on what worked in A."
  ];

  return (
    <div className="app-container">
      {/* Header */}
      <header className="header">
        <div className="logo-section">
          <h1>HookMetrics AI</h1>
          <span className="logo-subtitle">Cross-Platform Video RAG Engine</span>
        </div>
        <div className="key-config">
          <input
            type="password"
            placeholder="Gemini API Key"
            className="input-field"
            value={geminiKey}
            onChange={(e) => setGeminiKey(e.target.value)}
          />
          <input
            type="password"
            placeholder="OpenAI API Key"
            className="input-field"
            value={openaiKey}
            onChange={(e) => setOpenaiKey(e.target.value)}
          />
          <button className="btn btn-primary" onClick={saveKeys} style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }}>
            Save Keys
          </button>
        </div>
      </header>

      {/* Main Grid */}
      <main className="main-content">
        {/* Left Side: Setup and Analytics Cards */}
        <div className="left-panel">
          <div className="panel-card">
            <h2 className="panel-title">Video Input Config</h2>
            <form onSubmit={handleProcessVideos}>
              <div className="url-inputs-grid">
                <div className="input-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label>Video Source A (e.g. YouTube URL)</label>
                    <button
                      type="button"
                      className="manual-toggle-btn"
                      onClick={() => {
                        setShowManualA(true);
                        setManualAData(prev => ({ ...prev, use_manual: true }));
                      }}
                    >
                      {manualAData.use_manual ? '✓ Configured Manual' : 'Configure Manual Fallback'}
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="input-field"
                    style={{ width: '100%' }}
                    value={videoAUrl}
                    onChange={(e) => setVideoAUrl(e.target.value)}
                    disabled={manualAData.use_manual}
                  />
                </div>

                <div className="input-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label>Video Source B (e.g. Instagram / TikTok URL)</label>
                    <button
                      type="button"
                      className="manual-toggle-btn"
                      onClick={() => {
                        setShowManualB(true);
                        setManualBData(prev => ({ ...prev, use_manual: true }));
                      }}
                    >
                      {manualBData.use_manual ? '✓ Configured Manual' : 'Configure Manual Fallback'}
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder="https://www.instagram.com/reel/..."
                    className="input-field"
                    style={{ width: '100%' }}
                    value={videoBUrl}
                    onChange={(e) => setVideoBUrl(e.target.value)}
                    disabled={manualBData.use_manual}
                  />
                </div>
              </div>

              <div className="action-bar">
                <button type="submit" className="btn btn-primary" disabled={isProcessing}>
                  {isProcessing ? 'Analyzing & Indexing...' : 'Compare Videos'}
                </button>
              </div>
            </form>
            {processStatus && (
              <div style={{ marginTop: '1rem', fontSize: '0.9rem', color: 'var(--accent-color)' }}>
                ⏳ {processStatus}
              </div>
            )}
          </div>

          {/* Cards Display */}
          {processedData && (
            <>
              {/* Dynamic Comparison Panel */}
              <div className="comparison-box">
                <div className="comparison-stat">
                  <div className="comparison-stat-label">Engagement Winner</div>
                  <div className="comparison-stat-val" style={{ color: processedData.video_a.engagement_rate > processedData.video_b.engagement_rate ? 'var(--accent-color)' : '#a855f7' }}>
                    {processedData.video_a.engagement_rate > processedData.video_b.engagement_rate ? 'Video A' : 'Video B'}
                  </div>
                </div>
                <div className="comparison-stat">
                  <div className="comparison-stat-label">Ratio Difference</div>
                  <div className="comparison-stat-val">
                    {Math.max(processedData.video_a.engagement_rate, processedData.video_b.engagement_rate) / 
                     Math.min(processedData.video_a.engagement_rate || 1, processedData.video_b.engagement_rate || 1) === Infinity ? 
                     'N/A' : 
                     `${(Math.max(processedData.video_a.engagement_rate, processedData.video_b.engagement_rate) / 
                         Math.max(processedData.video_b.engagement_rate || 1, 0.001)).toFixed(1)}x`}
                  </div>
                </div>
              </div>

              <div className="cards-container">
                {/* Video A Card */}
                <div className="video-card">
                  <div className="card-header-badge badge-a">
                    <span>Video A - {processedData.video_a.platform}</span>
                  </div>
                  <div className="card-body">
                    <h3 className="card-title">{processedData.video_a.title}</h3>
                    <div className="creator-info">
                      <span>By <strong className="creator-name">{processedData.video_a.creator}</strong></span>
                      <span>{processedData.video_a.follower_count.toLocaleString()} followers</span>
                    </div>
                    <div className="metrics-grid">
                      <div className="metric-item">
                        <span className="metric-label">Views</span>
                        <span className="metric-value">{processedData.video_a.views.toLocaleString()}</span>
                      </div>
                      <div className="metric-item">
                        <span className="metric-label">Likes</span>
                        <span className="metric-value">{processedData.video_a.likes.toLocaleString()}</span>
                      </div>
                      <div className="metric-item">
                        <span className="metric-label">Comments</span>
                        <span className="metric-value">{processedData.video_a.comments.toLocaleString()}</span>
                      </div>
                      <div className="metric-item">
                        <span className="metric-label">Engagement Rate</span>
                        <span className="metric-value">{processedData.video_a.engagement_rate.toFixed(2)}%</span>
                        <span className={getErBadgeClass(processedData.video_a.engagement_rate)}>
                          {processedData.video_a.engagement_rate >= 5.0 ? 'High' : processedData.video_a.engagement_rate >= 2.0 ? 'Medium' : 'Low'}
                        </span>
                      </div>
                    </div>
                    <div>
                      <span className="metric-label" style={{ fontSize: '0.7rem' }}>Duration: {processedData.video_a.duration}s</span>
                      {processedData.video_a.hashtags && processedData.video_a.hashtags.length > 0 && (
                        <div className="hashtags-container">
                          {processedData.video_a.hashtags.slice(0, 5).map((tag, idx) => (
                            <span key={idx} className="hashtag">{tag}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Video B Card */}
                <div className="video-card">
                  <div className="card-header-badge badge-b">
                    <span>Video B - {processedData.video_b.platform}</span>
                  </div>
                  <div className="card-body">
                    <h3 className="card-title">{processedData.video_b.title}</h3>
                    <div className="creator-info">
                      <span>By <strong className="creator-name">{processedData.video_b.creator}</strong></span>
                      <span>{processedData.video_b.follower_count.toLocaleString()} followers</span>
                    </div>
                    <div className="metrics-grid">
                      <div className="metric-item">
                        <span className="metric-label">Views</span>
                        <span className="metric-value">{processedData.video_b.views.toLocaleString()}</span>
                      </div>
                      <div className="metric-item">
                        <span className="metric-label">Likes</span>
                        <span className="metric-value">{processedData.video_b.likes.toLocaleString()}</span>
                      </div>
                      <div className="metric-item">
                        <span className="metric-label">Comments</span>
                        <span className="metric-value">{processedData.video_b.comments.toLocaleString()}</span>
                      </div>
                      <div className="metric-item">
                        <span className="metric-label">Engagement Rate</span>
                        <span className="metric-value">{processedData.video_b.engagement_rate.toFixed(2)}%</span>
                        <span className={getErBadgeClass(processedData.video_b.engagement_rate)}>
                          {processedData.video_b.engagement_rate >= 5.0 ? 'High' : processedData.video_b.engagement_rate >= 2.0 ? 'Medium' : 'Low'}
                        </span>
                      </div>
                    </div>
                    <div>
                      <span className="metric-label" style={{ fontSize: '0.7rem' }}>Duration: {processedData.video_b.duration}s</span>
                      {processedData.video_b.hashtags && processedData.video_b.hashtags.length > 0 && (
                        <div className="hashtags-container">
                          {processedData.video_b.hashtags.slice(0, 5).map((tag, idx) => (
                            <span key={idx} className="hashtag">{tag}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Right Side: RAG Chat Box */}
        <div className="right-panel">
          <div className="chat-header">
            <h3>Growth Analyst Chat</h3>
          </div>

          <div className="messages-list">
            {chatHistory.length === 0 ? (
              <div style={{ textAlign: 'center', color: 'var(--text-secondary)', marginTop: '2rem', padding: '1rem' }}>
                👈 Process two videos first, then compare them in the chat panel here!
              </div>
            ) : (
              chatHistory.map((msg, index) => (
                <div key={index} className={`message-bubble ${msg.role === 'user' ? 'message-user' : 'message-assistant'} ${msg.isError ? 'message-error' : ''}`}>
                  <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>
                  
                  {/* Citations list */}
                  {msg.citations && msg.citations.length > 0 && (
                    <div className="citations-box">
                      <div className="citations-title">Retrieved Evidence Citations:</div>
                      {msg.citations.map((cite, cIdx) => (
                        <div 
                          key={cIdx} 
                          className="citation-pill"
                          title={cite.content}
                          onClick={() => alert(`Context chunk from ${cite.video_id === 'A' ? 'Video A' : 'Video B'}:\n\n"${cite.content}"`)}
                        >
                          <span className="citation-badge" style={{ color: cite.video_id === 'A' ? 'var(--accent-color)' : '#a855f7' }}>
                            [{cite.video_id === 'A' ? 'A' : 'B'}]
                          </span>
                          chunk #{cite.chunk_index}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}

            {/* Currently streaming response */}
            {isStreaming && currentStreamedText && (
              <div className="message-bubble message-assistant">
                <div style={{ whiteSpace: 'pre-wrap' }}>{currentStreamedText}</div>
                {currentCitations && currentCitations.length > 0 && (
                  <div className="citations-box">
                    <div className="citations-title">Loading Citations...</div>
                  </div>
                )}
              </div>
            )}
            
            <div ref={chatEndRef} />
          </div>

          {/* Preset sample questions */}
          {processedData && (
            <div className="suggestion-chips">
              {sampleQuestions.map((q, idx) => (
                <button
                  key={idx}
                  className="suggestion-chip"
                  onClick={() => handleSendQuery(null, q)}
                  disabled={isStreaming}
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {/* User message input */}
          <form onSubmit={handleSendQuery} className="chat-input-area">
            <input
              type="text"
              placeholder="Ask growth analyst..."
              className="input-field"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              disabled={isStreaming || !processedData}
            />
            <button type="submit" className="btn btn-primary" disabled={isStreaming || !processedData}>
              Send
            </button>
          </form>
        </div>
      </main>

      {/* Manual Input Modal - Video A */}
      {showManualA && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3>Manual Setup - Video A</h3>
              <button className="modal-close" onClick={() => setShowManualA(false)}>×</button>
            </div>
            <div className="input-group">
              <label>Video Title</label>
              <input
                type="text"
                className="input-field"
                style={{ width: '100%' }}
                value={manualAData.title}
                onChange={(e) => setManualAData({ ...manualAData, title: e.target.value })}
              />
            </div>
            <div className="input-group">
              <label>Creator Profile Name</label>
              <input
                type="text"
                className="input-field"
                style={{ width: '100%' }}
                value={manualAData.creator}
                onChange={(e) => setManualAData({ ...manualAData, creator: e.target.value })}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div className="input-group">
                <label>Follower Count</label>
                <input
                  type="number"
                  className="input-field"
                  style={{ width: '100%' }}
                  value={manualAData.follower_count}
                  onChange={(e) => setManualAData({ ...manualAData, follower_count: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label>Views</label>
                <input
                  type="number"
                  className="input-field"
                  style={{ width: '100%' }}
                  value={manualAData.views}
                  onChange={(e) => setManualAData({ ...manualAData, views: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label>Likes</label>
                <input
                  type="number"
                  className="input-field"
                  style={{ width: '100%' }}
                  value={manualAData.likes}
                  onChange={(e) => setManualAData({ ...manualAData, likes: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label>Comments</label>
                <input
                  type="number"
                  className="input-field"
                  style={{ width: '100%' }}
                  value={manualAData.comments}
                  onChange={(e) => setManualAData({ ...manualAData, comments: e.target.value })}
                />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div className="input-group">
                <label>Duration (Seconds)</label>
                <input
                  type="number"
                  className="input-field"
                  style={{ width: '100%' }}
                  value={manualAData.duration}
                  onChange={(e) => setManualAData({ ...manualAData, duration: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label>Hashtags (space-separated)</label>
                <input
                  type="text"
                  className="input-field"
                  style={{ width: '100%' }}
                  value={manualAData.hashtags}
                  onChange={(e) => setManualAData({ ...manualAData, hashtags: e.target.value })}
                />
              </div>
            </div>
            <div className="input-group">
              <label>Transcript Text (For RAG Engine)</label>
              <textarea
                className="textarea-field"
                value={manualAData.transcript}
                onChange={(e) => setManualAData({ ...manualAData, transcript: e.target.value })}
              />
            </div>
            <button className="btn btn-primary" onClick={() => setShowManualA(false)}>
              Save Configuration
            </button>
          </div>
        </div>
      )}

      {/* Manual Input Modal - Video B */}
      {showManualB && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3>Manual Setup - Video B</h3>
              <button className="modal-close" onClick={() => setShowManualB(false)}>×</button>
            </div>
            <div className="input-group">
              <label>Video Title</label>
              <input
                type="text"
                className="input-field"
                style={{ width: '100%' }}
                value={manualBData.title}
                onChange={(e) => setManualBData({ ...manualBData, title: e.target.value })}
              />
            </div>
            <div className="input-group">
              <label>Creator Profile Name</label>
              <input
                type="text"
                className="input-field"
                style={{ width: '100%' }}
                value={manualBData.creator}
                onChange={(e) => setManualBData({ ...manualBData, creator: e.target.value })}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div className="input-group">
                <label>Follower Count</label>
                <input
                  type="number"
                  className="input-field"
                  style={{ width: '100%' }}
                  value={manualBData.follower_count}
                  onChange={(e) => setManualBData({ ...manualBData, follower_count: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label>Views</label>
                <input
                  type="number"
                  className="input-field"
                  style={{ width: '100%' }}
                  value={manualBData.views}
                  onChange={(e) => setManualBData({ ...manualBData, views: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label>Likes</label>
                <input
                  type="number"
                  className="input-field"
                  style={{ width: '100%' }}
                  value={manualBData.likes}
                  onChange={(e) => setManualBData({ ...manualBData, likes: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label>Comments</label>
                <input
                  type="number"
                  className="input-field"
                  style={{ width: '100%' }}
                  value={manualBData.comments}
                  onChange={(e) => setManualBData({ ...manualBData, comments: e.target.value })}
                />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div className="input-group">
                <label>Duration (Seconds)</label>
                <input
                  type="number"
                  className="input-field"
                  style={{ width: '100%' }}
                  value={manualBData.duration}
                  onChange={(e) => setManualBData({ ...manualBData, duration: e.target.value })}
                />
              </div>
              <div className="input-group">
                <label>Hashtags (space-separated)</label>
                <input
                  type="text"
                  className="input-field"
                  style={{ width: '100%' }}
                  value={manualBData.hashtags}
                  onChange={(e) => setManualBData({ ...manualBData, hashtags: e.target.value })}
                />
              </div>
            </div>
            <div className="input-group">
              <label>Transcript Text (For RAG Engine)</label>
              <textarea
                className="textarea-field"
                value={manualBData.transcript}
                onChange={(e) => setManualBData({ ...manualBData, transcript: e.target.value })}
              />
            </div>
            <button className="btn btn-primary" onClick={() => setShowManualB(false)}>
              Save Configuration
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;

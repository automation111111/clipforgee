// ClipForge Server — Node.js/Express proxy for OpenAI Sora API
// Solves iOS Safari "Load failed" by handling all API calls server-side
// Local: node server.js → open http://localhost:3000
// Render: set OPENAI_API_KEY in Environment tab, deploy automatically

try { require('dotenv').config(); } catch(e) {} // optional — Render sets env vars directly
const express = require('express');
const fetch   = require('node-fetch');
const cors    = require('cors');
const path    = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const OPENAI_KEY = process.env.OPENAI_API_KEY;

if (!OPENAI_KEY) {
  console.error('ERROR: OPENAI_API_KEY not set in .env file');
  process.exit(1);
}

// ── Middleware ────────────────────────────────────────
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ── Health check ──────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ ok: true, message: 'ClipForge server running' });
});

// ── POST /api/videos — Create Sora 2 video job ────────
app.post('/api/videos', async (req, res) => {
  const { prompt, n_seconds, size, n_variants } = req.body;
  const seconds = n_seconds || 5;

  if (!prompt || !prompt.trim()) {
    return res.status(400).json({ error: { message: 'Prompt is required.' } });
  }

  console.log(`[Sora] Creating job | ${seconds}s | ${size} | "${prompt.slice(0,60)}…"`);

  try {
    const FormData = require('form-data');
    const form = new FormData();
    form.append('model', 'sora-2');
    form.append('prompt', prompt.trim());
    form.append('seconds', String(seconds));  // OpenAI uses 'seconds' not 'n_seconds'
    form.append('size', size || '1280x720');
    form.append('n_variants', String(n_variants || 1));

    const response = await fetch('https://api.openai.com/v1/videos', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OPENAI_KEY}`,
        ...form.getHeaders(),
      },
      body: form,
    });

    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } 
    catch { return res.status(500).json({ error: { message: `OpenAI returned non-JSON: ${text.slice(0,200)}` } }); }

    if (!response.ok || data.error) {
      console.error('[Sora] API error:', data?.error?.message || text.slice(0,200));
      return res.status(response.status).json(data);
    }

    console.log(`[Sora] Job created: ${data.id}`);
    res.json(data);

  } catch (err) {
    console.error('[Sora] Fetch error:', err.message);
    res.status(500).json({ error: { message: `Server error: ${err.message}` } });
  }
});

// ── GET /api/videos/:id — Poll job status ─────────────
app.get('/api/videos/:id', async (req, res) => {
  const jobId = req.params.id;

  try {
    const response = await fetch(`https://api.openai.com/v1/videos/${jobId}`, {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${OPENAI_KEY}` },
    });

    const text = await response.text();
    let data;
    try { data = JSON.parse(text); }
    catch { return res.status(500).json({ error: { message: `Non-JSON poll response: ${text.slice(0,200)}` } }); }

    if (!response.ok || data.error) {
      return res.status(response.status).json(data);
    }

    res.json(data);

  } catch (err) {
    console.error('[Poll] Error:', err.message);
    res.status(500).json({ error: { message: err.message } });
  }
});

// ── GET /api/videos/:id/content — Download video blob ─
app.get('/api/videos/:id/content', async (req, res) => {
  const jobId = req.params.id;
  console.log(`[Download] Fetching video content for job: ${jobId}`);

  try {
    const response = await fetch(`https://api.openai.com/v1/videos/${jobId}/content`, {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${OPENAI_KEY}` },
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error('[Download] Error:', response.status, errText.slice(0,200));
      return res.status(response.status).json({ error: { message: `Download failed: HTTP ${response.status}` } });
    }

    // Stream the video directly to the browser
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="sora2-${jobId}.mp4"`);
    res.setHeader('Access-Control-Allow-Origin', '*');
    
    // Pipe the response stream directly — no buffering into memory
    response.body.pipe(res);

  } catch (err) {
    console.error('[Download] Fetch error:', err.message);
    res.status(500).json({ error: { message: err.message } });
  }
});

// ── Start server ──────────────────────────────────────
app.listen(PORT, () => {
  console.log('');
  console.log('  ╔══════════════════════════════════════╗');
  console.log('  ║   ClipForge Server — Running!        ║');
  console.log(`  ║   http://localhost:${PORT}              ║`);
  console.log('  ║                                      ║');
  console.log('  ║   Open the URL above in your browser ║');
  console.log('  ║   Press Ctrl+C to stop               ║');
  console.log('  ╚══════════════════════════════════════╝');
  console.log('');
});

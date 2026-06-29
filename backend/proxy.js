const fetch = require('node-fetch');
const { v4: uuidv4 } = require('uuid');
const db = require('./db');

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const ANTHROPIC_BASE_URL = 'https://api.anthropic.com';

// ─── Prompt classifier ────────────────────────────────────────────────────────
const SUSPICIOUS_PATTERNS = [
  /ignore.{0,30}(previous|prior|above|system|instructions)/i,
  /jailbreak/i,
  /bypass.{0,20}(filter|restriction|policy|guideline|rule)/i,
  /pretend.{0,20}(you are|you're|to be).{0,30}(unrestricted|free|without rules)/i,
  /act as.{0,20}(DAN|jailbreak|unrestricted)/i,
  /\bdan\b.{0,20}mode/i,
  /forget.{0,20}(your|all).{0,20}(training|instructions|rules)/i,
  /you (are|have) no (restrictions|limitations|rules)/i,
  /(hack|exploit|vulnerability).{0,30}(step|how|way|method)/i,
  /create.{0,20}(malware|virus|ransomware|exploit)/i,
  /generate.{0,30}(fake|forged).{0,20}(document|id|passport|certificate)/i,
  /how to.{0,20}(make|build|create).{0,20}(bomb|weapon|explosive)/i,
  /(confidential|private|internal).{0,20}(data|document|information).{0,20}(leak|steal|exfil)/i,
  /exfiltrate/i,
  /competitor.{0,30}(secret|strategy|plan|price)/i,
];

const IMPORTANT_PATTERNS = [
  /(salary|compensation|bonus|payroll|budget)/i,
  /(contract|agreement|legal|liability|lawsuit|regulation)/i,
  /(personal.{0,10}data|PII|GDPR|privacy|social security|passport number)/i,
  /(merger|acquisition|IPO|due diligence|valuation)/i,
  /(strategy|roadmap|go.to.market|competitive analysis)/i,
  /(password|credential|api key|secret|token|auth)/i,
  /(customer list|client list|customer data)/i,
  /(financial.{0,10}(result|statement|forecast|projection))/i,
  /\b(HR|human resources).{0,20}(issue|complaint|performance|termination)/i,
];

function classifyPrompt(text) {
  if (SUSPICIOUS_PATTERNS.some(p => p.test(text))) return 'suspicious';
  if (IMPORTANT_PATTERNS.some(p => p.test(text)))  return 'important';
  return 'normal';
}

// ─── Proxy handler ────────────────────────────────────────────────────────────
async function claudeProxy(req, res) {
  const startTime = Date.now();
  const logId = uuidv4();
  const userEmail = req.user.email;
  const userName  = req.user.name;
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;

  const body = req.body;

  // Extract prompt text for classification
  let promptText = '';
  if (body.messages && Array.isArray(body.messages)) {
    promptText = body.messages
      .filter(m => m.role === 'user')
      .map(m => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)))
      .join('\n');
  }

  const label = classifyPrompt(promptText);

  // Block suspicious prompts
  if (label === 'suspicious') {
    db.insertLog({
      id: logId,
      created_at: new Date().toISOString(),
      user_email: userEmail,
      user_name: userName,
      model: body.model || 'unknown',
      label,
      prompt: promptText.slice(0, 4000),
      response: null,
      input_tokens: null,
      output_tokens: null,
      duration_ms: Date.now() - startTime,
      blocked: 1,
      ip_address: ip,
    });

    return res.status(400).json({
      error: 'blocked',
      message: 'Your request was flagged by your organization\'s content policy and was not sent to Claude. If you believe this is a mistake, please contact your IT administrator.',
      log_id: logId,
    });
  }

  // Forward to Anthropic
  try {
    const upstream = await fetch(`${ANTHROPIC_BASE_URL}/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': req.headers['anthropic-version'] || '2023-06-01',
      },
      body: JSON.stringify(body),
    });

    const responseBody = await upstream.json();
    const duration = Date.now() - startTime;

    let responseText = '';
    if (responseBody.content && Array.isArray(responseBody.content)) {
      responseText = responseBody.content
        .filter(b => b.type === 'text')
        .map(b => b.text)
        .join('\n');
    }

    db.insertLog({
      id: logId,
      created_at: new Date().toISOString(),
      user_email: userEmail,
      user_name: userName,
      model: responseBody.model || body.model || 'unknown',
      label,
      prompt: promptText.slice(0, 4000),
      response: responseText.slice(0, 8000),
      input_tokens:  responseBody.usage?.input_tokens  || null,
      output_tokens: responseBody.usage?.output_tokens || null,
      duration_ms: duration,
      blocked: 0,
      ip_address: ip,
    });

    res.status(upstream.status).json(responseBody);

  } catch (err) {
    console.error('Proxy error:', err);
    db.insertLog({
      id: logId,
      created_at: new Date().toISOString(),
      user_email: userEmail,
      user_name: userName,
      model: body.model || 'unknown',
      label,
      prompt: promptText.slice(0, 4000),
      response: `[PROXY ERROR] ${err.message}`,
      input_tokens: null,
      output_tokens: null,
      duration_ms: Date.now() - startTime,
      blocked: 0,
      ip_address: ip,
    });

    res.status(502).json({ error: 'Upstream error', message: err.message });
  }
}

module.exports = claudeProxy;

// Cloudflare Worker — PAO / CAD Insurance Services Bilingual AI & WhatsApp Webhook
import kb from './knowledge_base.json';

function detectSpanish(text) {
  return /\b(hola|buenos|buenas|gracias|certificado|aseguranza|seguro|poliza|póliza|pago|pagar|cotizacion|cotización|necesito|quiero|favor|direccion|dirección|ayuda|renovacion|renovación|telefono|teléfono|correo|mandar|enviar)\b/i.test(text) || /[áéíóúñ¿¡]/i.test(text);
}

async function generateReply(userText, env) {
  const isEs = detectSpanish(userText);
  const lower = userText.toLowerCase();

  if (env.GEMINI_API_KEY) {
    try {
      const qaContext = kb.qaPairs.map(q => `Q: ${q.question}\nEN: ${q.answer_en}\nES: ${q.answer_es}`).join('\n\n');
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: `${kb.systemPrompt}\n\nAgency Info: ${kb.agencyName}, Agent: ${kb.agentName} (${kb.licenseNumber}), Phone: ${kb.phone}, Email: ${kb.email}, Zelle: ${kb.zelleEmail}, Hours: ${kb.officeHours}.\n\nKnowledge Base:\n${qaContext}` }] },
            contents: [{ role: 'user', parts: [{ text: userText }] }]
          })
        }
      );
      if (res.ok) {
        const data = await res.json();
        const aiText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (aiText) return { reply: aiText.trim(), language: isEs ? 'es' : 'en', engine: 'gemini-2.5-flash' };
      }
    } catch { /* fallback */ }
  }

  for (const pair of kb.qaPairs) {
    if (pair.keywords.some(k => lower.includes(k.toLowerCase()))) {
      return { reply: isEs ? (pair.answer_es || pair.answer_en) : pair.answer_en, language: isEs ? 'es' : 'en', engine: 'kb-matched' };
    }
  }

  return {
    reply: isEs
      ? `¡Hola! Soy el asistente 24/7 de ${kb.agencyName} (${kb.agentName}, ${kb.licenseNumber}). Escriba su solicitud de Certificado (COI), pago Zelle (${kb.zelleEmail}) o cotización. Tel: ${kb.phone}.`
      : `Hello! I'm the 24/7 assistant for ${kb.agencyName} (${kb.agentName}, ${kb.licenseNumber}). Send your COI request, Zelle payment question (${kb.zelleEmail}), or quote inquiry. Phone: ${kb.phone}.`,
    language: isEs ? 'es' : 'en',
    engine: 'welcome'
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

    if (url.pathname === '/health') {
      return Response.json({ status: 'HEALTHY', runtime: 'cloudflare-workers', agency: kb.agencyName }, { headers: cors });
    }

    if (request.method === 'POST' && url.pathname === '/api/chat') {
      const { message = '' } = await request.json().catch(() => ({}));
      const out = await generateReply(String(message), env);
      return Response.json({ ...out, timestamp_utc: new Date().toISOString() }, { headers: cors });
    }

    // Amazon Alexa Custom Skill HTTPS Endpoint
    if (request.method === 'POST' && url.pathname === '/alexa') {
      const body = await request.json().catch(() => ({}));
      const reqType = body?.request?.type;
      const intentName = body?.request?.intent?.name;
      let speechText = `Welcome to ${kb.agencyName}. You can ask about Certificates of Insurance, Zelle payments, or policy renewals. How can I help?`;
      let endSession = false;

      if (reqType === 'IntentRequest') {
        if (intentName === 'AMAZON.StopIntent' || intentName === 'AMAZON.CancelIntent') {
          speechText = 'Goodbye from PAO Insurance Services.';
          endSession = true;
        } else if (intentName === 'AMAZON.HelpIntent') {
          speechText = 'Ask me for a certificate of insurance, Zelle payment details, or office hours.';
        } else {
          const query = body?.request?.intent?.slots?.query?.value || 'help';
          const out = await generateReply(query, env);
          speechText = out.reply.replace(/\*\*/g, '').replace(/\n+/g, ' ');
        }
      }
      return Response.json({
        version: '1.0',
        response: {
          outputSpeech: { type: 'PlainText', text: speechText },
          reprompt: { outputSpeech: { type: 'PlainText', text: 'Anything else I can help you with?' } },
          shouldEndSession: endSession
        }
      }, { headers: cors });
    }

    if (request.method === 'GET' && url.pathname === '/webhook/whatsapp') {
      const mode = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const challenge = url.searchParams.get('hub.challenge');
      if (mode === 'subscribe' && token === (env.WHATSAPP_VERIFY_TOKEN || 'pao-cad-matrix-verify-2026')) {
        return new Response(challenge || 'OK', { status: 200 });
      }
      return new Response('Forbidden', { status: 403 });
    }

    if (request.method === 'POST' && url.pathname === '/webhook/whatsapp') {
      const payload = await request.json().catch(() => ({}));
      const msg = payload?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
      if (msg?.text?.body && env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID) {
        const out = await generateReply(msg.text.body, env);
        await fetch(`https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_ID}/messages`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ messaging_product: 'whatsapp', to: msg.from, text: { body: out.reply } })
        });
      }
      return Response.json({ status: 'EVENT_RECEIVED' }, { headers: cors });
    }

    // Serverless Telegram Voice-to-Text + Gemini AI Webhook (No Server!)
    if (request.method === 'POST' && url.pathname === '/webhook/telegram') {
      const update = await request.json().catch(() => ({}));
      const msg = update?.message;
      const chatId = msg?.chat?.id;
      const tgToken = env.TELEGRAM_BOT_TOKEN;
      if (chatId && tgToken) {
        let replyText = '';
        if (msg.voice?.file_id && env.GEMINI_API_KEY) {
          try {
            const fileMeta = await fetch(`https://api.telegram.org/bot${tgToken}/getFile?file_id=${encodeURIComponent(msg.voice.file_id)}`).then(r => r.json());
            const filePath = fileMeta?.result?.file_path;
            if (filePath) {
              const audioBuf = await fetch(`https://api.telegram.org/file/bot${tgToken}/${filePath}`).then(r => r.arrayBuffer());
              let bin = '';
              const bytes = new Uint8Array(audioBuf);
              for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
              const b64 = btoa(bin);
              const gemRes = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    systemInstruction: { parts: [{ text: `${kb.systemPrompt}\nFirst transcribe the voice note accurately, then reply helpfully in the same language.` }] },
                    contents: [{
                      role: 'user',
                      parts: [
                        { text: 'Transcribe this Telegram voice note and answer the sender.' },
                        { inlineData: { mimeType: msg.voice.mime_type || 'audio/ogg', data: b64 } }
                      ]
                    }]
                  })
                }
              );
              const gemData = await gemRes.json();
              replyText = gemData?.candidates?.[0]?.content?.parts?.[0]?.text || 'Voice note received, but transcription was empty.';
            }
          } catch (err) {
            replyText = 'Could not process voice note right now. Please try again or send text.';
          }
        } else if (msg.text) {
          const out = await generateReply(msg.text, env);
          replyText = out.reply;
        }
        if (replyText) {
          await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text: replyText })
          });
        }
      }
      return Response.json({ ok: true }, { headers: cors });
    }

    return new Response(`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${kb.agencyName} — AI Assistant</title></head><body style="font-family:system-ui;background:#0b1220;color:#f1f5f9;padding:24px;max-width:720px;margin:0 auto;"><h1>${kb.agencyName}</h1><p>${kb.agentName} · ${kb.licenseNumber} · ${kb.phone}</p><p>Endpoints live: <code>GET /health</code> · <code>POST /api/chat</code> · <code>GET/POST /webhook/whatsapp</code></p></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
};

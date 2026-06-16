const apiKeyInput = document.getElementById('apiKey');
const fileInput = document.getElementById('fileInput');
const video = document.getElementById('video');
const startBtn = document.getElementById('startBtn');
const downloadBtn = document.getElementById('downloadBtn');
const statusEl = document.getElementById('status');
const transcriptEl = document.getElementById('transcript');
const translationEl = document.getElementById('translation');
const targetLangEl = document.getElementById('targetLang');

let currentBlob = null;
let srtContent = '';

// 1. Carrega o vídeo local usando o Live Server
fileInput.addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  const url = URL.createObjectURL(f);
  video.src = url;
  currentBlob = f;
  transcriptEl.value = '';
  translationEl.value = '';
  downloadBtn.disabled = true;
  setStatus('Vídeo carregado com sucesso!');
});

function setStatus(t) { statusEl.textContent = t; }

// 2. Fluxo Principal usando a Nuvem Gratuita da Groq
startBtn.addEventListener('click', async () => {
  if (!currentBlob) return setStatus('Envie um vídeo primeiro');
  const key = apiKeyInput.value.trim();
  if (!key) return setStatus('Insira sua Groq API Key no campo acima');

  try {
    startBtn.disabled = true;
    
    // Transcrição Gratuita com Whisper Large V3 (Convertendo JSON para SRT)
    setStatus('Groq/Whisper extraindo áudio e gerando timestamps...');
    const originalSRT = await transcribeAudioWithGroq(currentBlob, key);
    transcriptEl.value = originalSRT;

    // Tradução Gratuita com Llama 3
    setStatus('Groq/Llama traduzindo os blocos de legenda...');
    const target = targetLangEl.value;
    const translatedSRT = await translateSRTWithGroq(originalSRT, target, key);
    translationEl.value = translatedSRT;

    srtContent = translatedSRT; 
    downloadBtn.disabled = false;
    setStatus('Pronto — baixe seu arquivo .SRT');
  } catch (err) {
    console.error(err);
    setStatus('Erro: ' + (err.message || err));
  } finally {
    startBtn.disabled = false;
  }
});

// 3. Função de Download do arquivo final
downloadBtn.addEventListener('click', () => {
  const name = (currentBlob && currentBlob.name) ? currentBlob.name.replace(/\.[^/.]+$/, '') : 'ccsubs';
  const blob = new Blob([srtContent], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${name}.srt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
});

// Conecta com o Whisper da Groq usando o formato aceito por eles
async function transcribeAudioWithGroq(videoFile, apiKey) {
  const url = 'https://api.groq.com/openai/v1/audio/transcriptions';
  const fd = new FormData();
  
  fd.append('file', videoFile);
  fd.append('model', 'whisper-large-v3');
  fd.append('response_format', 'verbose_json'); // <--- Correção aqui: Groq exige verbose_json

  const resp = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: fd
  });

  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error('A transcrição na Groq falhou: ' + txt);
  }

  const data = await resp.json();
  
  if (!data.segments) {
    throw new Error('Nenhum bloco de fala foi detectado no vídeo.');
  }

  // Conversor de JSON para formato padrão de Legenda SRT
  let srt = '';
  data.segments.forEach((seg, index) => {
    srt += `${index + 1}\n`;
    srt += `${formatSRTTime(seg.start)} --> ${formatSRTTime(seg.end)}\n`;
    srt += `${seg.text.trim()}\n\n`;
  });

  return srt;
}

// Função auxiliar para transformar segundos puros no formato de relógio do SRT (00:00:00,000)
function formatSRTTime(seconds) {
  const hh = String(Math.floor(seconds / 3600)).padStart(2, '0');
  const mm = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
  const ss = String(Math.floor(seconds % 60)).padStart(2, '0');
  const ms = String(Math.floor((seconds % 1) * 1000)).padStart(3, '0');
  return `${hh}:${mm}:${ss},${ms}`;
}

// Conecta com o Llama 3 gratuito da Groq para traduzir o SRT
async function translateSRTWithGroq(srtText, targetLang, apiKey) {
  const url = 'https://api.groq.com/openai/v1/chat/completions';
  const prompt = `Traduza o arquivo SRT abaixo para o idioma correspondente ao código "${targetLang}" (ex: pt=Português, en=Inglês, es=Espanhol).
  
Regras estritas:
1. NÃO altere os números das legendas e nem os timestamps (ex: 00:00:01,000 --> 00:00:04,000). Mantenha-os idênticos.
2. Traduza apenas os textos das falas de forma natural.
3. Retorne APENAS o conteúdo do novo arquivo SRT traduzido. Não coloque nenhuma introdução, marcas de markdown (\`\`\`) ou comentário.

Conteúdo do SRT:
${srtText}`;

  const body = {
    model: 'llama-3.1-8b-instant',
    messages: [
      { role: 'system', content: 'Você é um robô tradutor especialista em localização de arquivos de legenda SRT.' },
      { role: 'user', content: prompt }
    ],
    temperature: 0.2
  };

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body)
  });

  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error('A tradução na Groq falhou: ' + txt);
  }

  const data = await resp.json();
  return data.choices?.[0]?.message?.content || '';
}
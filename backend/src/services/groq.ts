import { resolveUsage } from './aiProviders';

// Cliente de LLM agnostico de proveedor: resuelve base_url + api_key + modelo
// segun la asignacion de cada uso (chat / transcripcion) hecha en Ajustes.
// Compatible con la API de OpenAI (Groq, NVIDIA, OpenAI, etc.).

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatResult {
  content: string;
  toolCalls: ToolCall[];
}

export async function chatWithTools(messages: ChatMessage[], tools?: ToolDefinition[]): Promise<ChatResult> {
  const cfg = resolveUsage('chat');
  if (!cfg) throw new Error('No hay proveedor de IA asignado para el chat (configuralo en Ajustes)');

  const body: Record<string, unknown> = {
    model: cfg.model,
    messages,
    temperature: 0.7,
    max_tokens: 600,
  };
  if (tools && tools.length > 0) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }

  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`IA (${cfg.providerName}) chat error ${res.status}: ${errBody.slice(0, 300)}`);
  }
  const data = (await res.json()) as {
    choices: { message: { content: string | null; tool_calls?: ToolCall[] } }[];
  };
  const msg = data.choices[0]?.message;
  return {
    content: msg?.content?.trim() || '',
    toolCalls: msg?.tool_calls || [],
  };
}

export async function chatCompletion(messages: ChatMessage[]): Promise<string> {
  const result = await chatWithTools(messages);
  return result.content;
}

export async function transcribeAudio(buffer: Buffer, mimeType: string): Promise<string> {
  const cfg = resolveUsage('whisper');
  if (!cfg) throw new Error('No hay proveedor de IA asignado para la transcripcion de audio');

  const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'm4a' : 'mp3';
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), `audio.${ext}`);
  form.append('model', cfg.model);
  form.append('response_format', 'json');

  const res = await fetch(`${cfg.baseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.apiKey}` },
    body: form,
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`IA (${cfg.providerName}) transcripcion error ${res.status}: ${body.slice(0, 300)}`);
  }
  const data = (await res.json()) as { text: string };
  return (data.text || '').trim();
}

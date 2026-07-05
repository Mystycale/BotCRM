import { getSetting } from '../settings';

const GROQ_BASE = 'https://api.groq.com/openai/v1';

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
  const apiKey = await getSetting('groq_api_key');
  const model = (await getSetting('groq_chat_model')) || 'llama-3.3-70b-versatile';
  if (!apiKey) throw new Error('GROQ_API_KEY no configurada');

  const body: Record<string, unknown> = {
    model,
    messages,
    temperature: 0.7,
    max_tokens: 600,
  };
  if (tools && tools.length > 0) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }

  const res = await fetch(`${GROQ_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Groq chat error ${res.status}: ${errBody.slice(0, 300)}`);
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
  const apiKey = await getSetting('groq_api_key');
  const model = (await getSetting('groq_whisper_model')) || 'whisper-large-v3-turbo';
  if (!apiKey) throw new Error('GROQ_API_KEY no configurada');

  const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'm4a' : 'mp3';
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), `audio.${ext}`);
  form.append('model', model);
  form.append('response_format', 'json');

  const res = await fetch(`${GROQ_BASE}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Groq whisper error ${res.status}: ${body.slice(0, 300)}`);
  }
  const data = (await res.json()) as { text: string };
  return (data.text || '').trim();
}

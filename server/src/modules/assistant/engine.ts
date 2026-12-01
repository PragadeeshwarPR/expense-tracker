import { GoogleGenAI, type Content, type FunctionCall, type Part } from '@google/genai';

export type ToolParamSchema = {
  type: 'object';
  properties: Record<string, { type: 'string' | 'integer' | 'number'; description: string; enum?: string[] }>;
  required?: string[];
};

export type ToolDef = {
  name: string;
  description: string;
  parameters: ToolParamSchema;
  /** Runs server-side, already bound to the authenticated user. Results are returned to the model as data. */
  execute(args: Record<string, unknown>): Promise<unknown>;
};

export type ChatTurn = { role: 'user' | 'assistant'; content: string };

/** Anything that can answer a conversation using the supplied tools. Gemini in production, a fake in tests. */
export interface ChatEngine {
  run(opts: { system: string; history: ChatTurn[]; tools: ToolDef[] }): Promise<string>;
}

export class EngineError extends Error {
  constructor(
    public readonly kind: 'unavailable' | 'rate_limited' | 'failed',
    message: string,
  ) {
    super(message);
  }
}

const MAX_STEPS = 6;

/** The slice of the Gemini SDK we use — lets tests substitute a fake without network access. */
export type GeminiModelsApi = {
  generateContent(req: {
    model: string;
    contents: Content[];
    config: Record<string, unknown>;
  }): Promise<{ text?: string | undefined; functionCalls?: FunctionCall[] | undefined; candidates?: { content?: Content | undefined }[] | undefined }>;
};

export function createGeminiEngine(opts: { apiKey: string; model?: string | undefined; models?: GeminiModelsApi }): ChatEngine {
  const model = opts.model || 'gemini-flash-latest';
  const models: GeminiModelsApi = opts.models ?? (new GoogleGenAI({ apiKey: opts.apiKey }).models as unknown as GeminiModelsApi);

  return {
    async run({ system, history, tools }) {
      const contents: Content[] = history.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
      const byName = new Map(tools.map((t) => [t.name, t]));
      const config = {
        systemInstruction: system,
        temperature: 0.2,
        maxOutputTokens: 1024,
        tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }],
      };

      for (let step = 0; step < MAX_STEPS; step++) {
        let res;
        try {
          res = await models.generateContent({ model, contents, config });
        } catch (err) {
          const status = (err as { status?: number }).status;
          if (status === 429) throw new EngineError('rate_limited', 'The AI service is busy. Please try again in a moment.');
          if (status === 401 || status === 403) throw new EngineError('unavailable', 'The AI service rejected the server credentials.');
          throw new EngineError('failed', 'The AI service could not answer right now.');
        }

        const calls = res.functionCalls ?? [];
        if (calls.length === 0) {
          const text = res.text?.trim();
          if (!text) throw new EngineError('failed', 'The AI service returned an empty answer.');
          return text;
        }

        // Echo the model's own turn back untouched (keeps any thought signatures), then answer each call.
        const modelContent = res.candidates?.[0]?.content ?? { role: 'model', parts: calls.map((c) => ({ functionCall: c })) };
        contents.push(modelContent);
        const responses: Part[] = [];
        for (const call of calls) {
          const tool = byName.get(call.name ?? '');
          let result: unknown;
          try {
            result = tool ? await tool.execute((call.args ?? {}) as Record<string, unknown>) : { error: `Unknown tool ${call.name}` };
          } catch (err) {
            result = { error: err instanceof Error ? err.message : 'Tool failed' };
          }
          responses.push({ functionResponse: { name: call.name, response: { result } } });
        }
        contents.push({ role: 'user', parts: responses });
      }
      throw new EngineError('failed', 'The assistant needed too many steps to answer. Try a simpler question.');
    },
  };
}

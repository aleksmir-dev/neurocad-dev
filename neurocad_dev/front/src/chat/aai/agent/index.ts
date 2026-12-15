// app/core/chat/front/aai/agent/index.ts
//
// Агентский режим для супер-администратора: тот же транспорт, что у чата
// (SSE, Anthropic-совместимый протокол), но сервер вызывает инструменты
// модуля generator — читает и правит файлы в черновике, проверяет сборку.
// Отличие от обычного чата: здесь модель ходит по циклу «подумал → вызвал
// инструмент → получил результат», а в ответе приходит лента шагов.
//
// Почему не отдельный клиент: лента шагов — это тот же поток событий
// message_* вперемешку с tool_use/tool_result блоками. Достаточно читать SSE
// и складывать блоки по индексам, без нового стека.

import { create } from "zustand";
import { readServerSentEvents } from "../services/api/sse.js";
import { readMessageEvent } from "../services/api/parseEvent.js";
import type { MessageStreamEvent } from "../services/api/types.js";

const AGENT_BASE = "/generator/agent";

export type AgentStatus = "idle" | "running" | "error";

export type AgentBlock =
  | { kind: "text"; text: string }
  | { kind: "thinking"; text: string }
  | { kind: "tool"; name: string; input: unknown; result?: unknown; done: boolean };

export type AgentStep = AgentBlock;

type AgentState = {
  status: AgentStatus;
  error: string;
  blocks: AgentBlock[];
  run: (question: string) => Promise<void>;
  reset: () => void;
  stop: () => void;
};

let controller: AbortController | null = null;

export const useAgent = create<AgentState>((set, get) => ({
  status: "idle",
  error: "",
  blocks: [],

  reset: () => set({ status: "idle", error: "", blocks: [] }),

  stop: () => {
    controller?.abort();
    controller = null;
    set({ status: "idle" });
  },

  run: async (question: string) => {
    if (get().status === "running" || !question.trim()) return;
    controller = new AbortController();
    set({ status: "running", error: "", blocks: [] });

    const blocks: AgentBlock[] = [];
    const push = (block: AgentBlock) => {
      blocks.push(block);
      set({ blocks: [...blocks] });
    };
    const lastText = () => {
      const last = blocks[blocks.length - 1];
      return last && last.kind === "text" ? last : null;
    };
    const toolByUseId = new Map<string, AgentBlock & { kind: "tool" }>();

    try {
      const response = await fetch(`${AGENT_BASE}/messages`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ messages: [{ role: "user", content: question }] }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new Error(text || `HTTP ${response.status}`);
      }
      if (!response.body) throw new Error("пустой ответ сервера");
      for await (const message of readServerSentEvents(response.body, controller?.signal)) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(message.data);
        } catch {
          continue;
        }
        const event: MessageStreamEvent | null = readMessageEvent(parsed);
        if (!event) continue;
        switch (event.type) {
          case "content_block_start": {
            const block = event.content_block as Record<string, unknown>;
            if (block.type === "tool_use") {
              const tool = {
                kind: "tool" as const,
                name: String(block.name ?? ""),
                input: block.input ?? {},
                done: false,
              };
              toolByUseId.set(String(block.id ?? ""), tool);
              push(tool);
            }
            break;
          }
          case "content_block_delta": {
            const delta = event.delta as Record<string, unknown>;
            if (delta.type === "text_delta") {
              const target = lastText();
              if (target) target.text += String(delta.text ?? "");
              else push({ kind: "text", text: String(delta.text ?? "") });
              set({ blocks: [...blocks] });
            } else if (delta.type === "thinking_delta") {
              const last = blocks[blocks.length - 1];
              if (last && last.kind === "thinking") last.text += String(delta.thinking ?? "");
              else push({ kind: "thinking", text: String(delta.thinking ?? "") });
              set({ blocks: [...blocks] });
            }
            break;
          }
          case "message_delta": {
            // сервер может прислать итог последнего инструмента
            const extra = (event as unknown as { tools_done?: { id: string; result: unknown }[] }).tools_done;
            for (const item of extra ?? []) {
              const tool = toolByUseId.get(String(item.id));
              if (tool) {
                tool.result = item.result;
                tool.done = true;
              }
            }
            set({ blocks: [...blocks] });
            break;
          }
          case "message_stop":
            set({ status: "idle" });
            controller = null;
            return;
          default:
            break;
        }
      }
      set({ status: "idle" });
      controller = null;
    } catch (error) {
      controller = null;
      const aborted = error instanceof DOMException && error.name === "AbortError";
      set({ status: aborted ? "idle" : "error", error: aborted ? "" : String(error) });
    }
  },
}));

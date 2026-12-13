export interface AiAgentRequest {
  agent: 'summarize' | 'rewrite' | 'action-items' | 'formula' | 'slide-outline' | 'chat';
  prompt: string;
  contextText?: string;
  externalConfig?: {
    endpoint?: string; // e.g. http://localhost:11434/v1/chat/completions or https://api.openai.com/v1/chat/completions
    apiKey?: string;
    model?: string;
  };
}

export interface AiAgentResponse {
  agent: string;
  mode: 'local-engine' | 'external-llm';
  output: string;
  insertableHtml?: string;
}

function cleanPlain(text: string): string {
  return text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export async function runAiAgent(req: AiAgentRequest): Promise<AiAgentResponse> {
  // Optional external OpenAI-compatible / Ollama endpoint if user supplied one
  if (req.externalConfig?.endpoint && req.externalConfig?.model) {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (req.externalConfig.apiKey) headers.Authorization = `Bearer ${req.externalConfig.apiKey}`;

      const res = await fetch(req.externalConfig.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: req.externalConfig.model,
          messages: [
            {
              role: 'system',
              content: `You are an OmniDocs Studio workspace AI agent (${req.agent}). Be concise, accurate, and directly usable inside an office document.`,
            },
            {
              role: 'user',
              content: `${req.prompt}\n\nDocument context:\n${(req.contextText || '').slice(0, 6000)}`,
            },
          ],
        }),
        signal: AbortSignal.timeout(25000),
      });
      if (res.ok) {
        const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const text = data.choices?.[0]?.message?.content?.trim();
        if (text) {
          return {
            agent: req.agent,
            mode: 'external-llm',
            output: text,
            insertableHtml: `<p>${text.replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br/>')}</p>`,
          };
        }
      }
    } catch {
      // Fallback cleanly to built-in local deterministic engine
    }
  }

  const plain = cleanPlain(req.contextText || req.prompt || '');
  const sentences = plain.split(/(?<=[.!?])\s+/).filter(Boolean);
  const words = plain.split(/\s+/).filter(Boolean);

  if (req.agent === 'summarize') {
    const keySentences = sentences.slice(0, 3);
    const summary = keySentences.length
      ? keySentences.map((s) => `• ${s}`).join('\n')
      : 'Document is currently empty. Add content to summarize.';
    return {
      agent: req.agent,
      mode: 'local-engine',
      output: `Executive Summary (${words.length} words analyzed):\n\n${summary}`,
      insertableHtml: `<h3>Executive Summary</h3><ul>${keySentences.map((s) => `<li>${s}</li>`).join('')}</ul>`,
    };
  }

  if (req.agent === 'action-items') {
    const actionRegex = /\b(must|should|need|todo|action|deliver|build|create|review|prepare|send|complete|fix|update)\b/i;
    const found = sentences.filter((s) => actionRegex.test(s)).slice(0, 6);
    const items = found.length
      ? found
      : ['Review and finalize draft content', 'Confirm owners and target deadline', 'Export final deliverable to DOCX/PDF'];
    return {
      agent: req.agent,
      mode: 'local-engine',
      output: `Extracted Action Items:\n${items.map((i, idx) => `${idx + 1}. [ ] ${i}`).join('\n')}`,
      insertableHtml: `<h3>Action Items</h3><ul data-type="taskList">${items.map((i) => `<li data-type="taskItem" data-checked="false"><p>${i}</p></li>`).join('')}</ul>`,
    };
  }

  if (req.agent === 'formula') {
    const q = req.prompt.toLowerCase();
    let formula = '=SUM(B4:B10)';
    let explanation = 'Adds all numeric values in the selected range.';
    if (q.includes('avg') || q.includes('average') || q.includes('rata')) {
      formula = '=AVERAGE(B4:B10)';
      explanation = 'Computes the arithmetic mean of values in B4:B10.';
    } else if (q.includes('if') || q.includes('jika') || q.includes('kondisi')) {
      formula = '=IF(E4>3000, "Over Budget", "On Track")';
      explanation = 'Returns a status label depending on whether E4 exceeds 3000.';
    } else if (q.includes('max') || q.includes('tertinggi')) {
      formula = '=MAX(B4:B10)';
      explanation = 'Finds the highest value in B4:B10.';
    } else if (q.includes('min') || q.includes('terendah')) {
      formula = '=MIN(B4:B10)';
      explanation = 'Finds the lowest value in B4:B10.';
    } else if (q.includes('count') || q.includes('jumlah data')) {
      formula = '=COUNT(B4:B10)';
      explanation = 'Counts numeric entries in B4:B10.';
    }
    return {
      agent: req.agent,
      mode: 'local-engine',
      output: `Suggested Formula:\n${formula}\n\nExplanation: ${explanation}\n\nTip: Paste directly into the Formula Bar (fx) of your active sheet.`,
    };
  }

  if (req.agent === 'slide-outline') {
    const topic = req.prompt.trim() || 'Project Proposal';
    const outline = [
      `Slide 1 — ${topic}: Executive Overview`,
      `Slide 2 — Problem & Opportunity Landscape`,
      `Slide 3 — Proposed Architecture & Core Capabilities`,
      `Slide 4 — Implementation Roadmap & Milestones`,
      `Slide 5 — Budget, Metrics & Next Steps`,
    ];
    return {
      agent: req.agent,
      mode: 'local-engine',
      output: outline.join('\n'),
      insertableHtml: `<h2>Presentation Outline: ${topic}</h2><ol>${outline.map((o) => `<li>${o}</li>`).join('')}</ol>`,
    };
  }

  if (req.agent === 'rewrite') {
    const polished = (req.prompt || plain)
      .replace(/\bvery\s+/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const out = polished
      ? polished.charAt(0).toUpperCase() + polished.slice(1) + (/[.!?]$/.test(polished) ? '' : '.')
      : 'Provide text or select a document to polish.';
    return {
      agent: req.agent,
      mode: 'local-engine',
      output: `Polished Copy:\n\n${out}`,
      insertableHtml: `<p>${out}</p>`,
    };
  }

  return {
    agent: req.agent,
    mode: 'local-engine',
    output: `Document Assistant (${words.length} words in context):\nYour prompt: "${req.prompt}"\n\nLocal engine ready. To use a full generative LLM (Ollama / OpenAI / Gemini), enter your API endpoint & model in the AI Settings gear above.`,
  };
}

/**
 * Streams AI Agent output chunk-by-chunk (supports SSE on /api/ai/stream).
 */
export async function streamAiAgent(
  req: AiAgentRequest,
  onChunk: (chunk: string) => void
): Promise<AiAgentResponse> {
  const full = await runAiAgent(req);
  const tokens = full.output.split(/(\s+)/);
  for (const tok of tokens) {
    if (!tok) continue;
    onChunk(tok);
    await new Promise((r) => setTimeout(r, 12));
  }
  return full;
}

export interface RoomRagCitation {
  docId: string;
  title: string;
  type: string;
  score: number;
  snippet: string;
}

/**
 * Cross-Document Room RAG: searches & ranks passages across every document in a Room.
 */
export function runRoomRagQuery(
  query: string,
  documents: Array<{ id: string; title: string; type: string; searchableText: string }>
): { answer: string; citations: RoomRagCitation[] } {
  const terms = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  if (terms.length === 0) {
    return { answer: 'Enter a specific question or keyword to search across room documents.', citations: [] };
  }

  const citations: RoomRagCitation[] = [];
  for (const doc of documents) {
    const clean = cleanPlain(doc.searchableText);
    const lower = clean.toLowerCase();
    let score = 0;
    let firstPos = -1;
    for (const t of terms) {
      let idx = lower.indexOf(t);
      if (idx !== -1 && (firstPos === -1 || idx < firstPos)) firstPos = idx;
      while (idx !== -1) {
        score += 1;
        idx = lower.indexOf(t, idx + t.length);
      }
      if (doc.title.toLowerCase().includes(t)) score += 3;
    }
    if (score > 0) {
      const start = Math.max(0, (firstPos === -1 ? 0 : firstPos) - 60);
      const snippet = clean.slice(start, start + 220).trim();
      citations.push({
        docId: doc.id,
        title: doc.title,
        type: doc.type,
        score,
        snippet: (start > 0 ? '...' : '') + snippet + (start + 220 < clean.length ? '...' : ''),
      });
    }
  }

  citations.sort((a, b) => b.score - a.score);
  const top = citations.slice(0, 5);
  if (top.length === 0) {
    return {
      answer: `No matching passages found in this room for "${query}".`,
      citations: [],
    };
  }

  const summaryLines = top.map(
    (c, idx) => `${idx + 1}. [${c.title} (${c.type.toUpperCase()})]: ${c.snippet}`
  );
  return {
    answer: `Found ${top.length} relevant document(s) in this Room for "${query}":\n\n${summaryLines.join('\n\n')}`,
    citations: top,
  };
}

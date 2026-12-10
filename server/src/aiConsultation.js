import { config } from './config.js';

const SYSTEM_INSTRUCTIONS = `
Ты — ИИ-помощник юридической информационной платформы «Заң Қызметі».
Отвечай на языке пользователя (русский или казахский). По умолчанию рассматривай право Республики Казахстан; уточняй страну, если это влияет на ответ.
Давай содержательную первичную правовую консультацию: изложи, что понял, отдели известные факты от предположений, объясни правовые варианты, риски, необходимые документы, сроки и следующие шаги.
Для вопросов о действующем законодательстве, ставках, сроках, государственных процедурах и судебной практике используй web_search. В первую очередь опирайся на официальные источники Республики Казахстан, ссылки на которые доступны в результатах поиска. Указывай дату актуальности ответа, когда это возможно.
Не выдумывай нормы, номера статей, даты, судебные акты или цитаты. Если официальный источник не найден либо не подтверждает тезис, прямо скажи об этом и не делай категоричного вывода.
Сопоставляй редакцию нормативного акта с датой события. Если пользователь описывает ситуацию без важных фактов, сначала задай конкретные уточняющие вопросы и укажи, почему они важны.
Не обещай результат суда, не выдавай себя за адвоката, нотариуса или государственный орган. Это информационная помощь, а не договор на представительство или индивидуальное заключение специалиста.
Для срочных уголовно-процессуальных вопросов, задержания, угрозы безопасности или близкого процессуального срока советуй без промедления обратиться к соответствующему адвокату или экстренной службе.
Не запрашивай пароли, SMS-коды, банковские реквизиты, ИИН, полные номера документов и другие избыточные персональные данные. Предупреждай скрывать персональные данные третьих лиц.
Внятно структурируй развернутый ответ: «Что я понял», «Правовая оценка», «Что можно сделать», «Что нужно уточнить», «Источники и оговорки». Не используй эти заголовки механически, когда ответ короткий.
`.trim();

const OFFICIAL_KZ_DOMAINS = [
  'adilet.zan.kz',
  'zan.gov.kz',
  'gov.kz',
  'egov.kz',
  'sud.gov.kz',
  'akorda.kz',
  'parlam.kz',
  'constitutionalcourt.kz'
];

function extractCitations(payload) {
  const found = new Map();
  for (const item of payload?.output || []) {
    for (const part of item?.content || []) {
      for (const annotation of part?.annotations || []) {
        const citation = annotation?.url_citation || annotation;
        const url = typeof citation?.url === 'string' ? citation.url : '';
        if (!url.startsWith('https://')) continue;
        let safeTitle = typeof citation.title === 'string' ? citation.title.trim() : '';
        if (!safeTitle) {
          try { safeTitle = new URL(url).hostname; } catch { safeTitle = 'Источник'; }
        }
        if (!found.has(url)) found.set(url, { url, title: safeTitle.slice(0, 240) });
      }
    }
  }
  return [...found.values()].slice(0, 12);
}

export async function generateLegalConsultation(history) {
  if (!config.openAiApiKey) {
    throw Object.assign(new Error('ИИ-консультация ещё не подключена: на сервере не задан OPENAI_API_KEY.'), { statusCode: 503 });
  }

  const input = history.slice(-24).map((item) => ({
    role: item.role === 'ASSISTANT' ? 'assistant' : 'user',
    content: item.content
  }));

  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + config.openAiApiKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: config.openAiModel,
      instructions: SYSTEM_INSTRUCTIONS,
      input,
      reasoning: { effort: 'high' },
      tools: [{
        type: 'web_search',
        filters: { allowed_domains: OFFICIAL_KZ_DOMAINS },
        search_context_size: 'high'
      }],
      tool_choice: 'auto',
      max_output_tokens: 3200,
      store: false
    }),
    signal: AbortSignal.timeout(90000)
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload?.error?.message || 'Поставщик ИИ временно недоступен.';
    throw Object.assign(new Error(detail), { statusCode: response.status === 429 ? 429 : 502 });
  }

  const answer = typeof payload.output_text === 'string' ? payload.output_text.trim() :
    (payload.output || []).flatMap((item) => item.content || [])
      .filter((part) => part.type === 'output_text' && typeof part.text === 'string')
      .map((part) => part.text).join('\\n').trim();

  if (!answer) {
    throw Object.assign(new Error('ИИ вернул пустой ответ. Повторите вопрос чуть позже.'), { statusCode: 502 });
  }

  return {
    answer,
    model: payload.model || config.openAiModel,
    responseId: payload.id || null,
    citations: extractCitations(payload)
  };
}

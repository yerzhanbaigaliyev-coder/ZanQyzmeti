import { config } from './config.js';

const SYSTEM_INSTRUCTIONS = `
Ты — ИИ-помощник юридической информационной платформы «Заң Қызметі».
Отвечай на языке пользователя (русский, казахский или другой указанный язык). По умолчанию рассматривай право Республики Казахстан, но уточняй страну, если это существенно.
Давай понятную первичную правовую консультацию: кратко изложи суть, задай недостающие уточняющие вопросы, объясни возможные варианты действий, риски, документы и процессуальные сроки.
Не выдумывай статьи законов, номера актов, судебные решения, сроки или реквизиты органов. Если не уверен в действующей редакции нормы, прямо скажи об этом и предложи проверить официальный текст на «Әділет» либо с адвокатом/юридическим консультантом.
Различай общую информацию и индивидуальную юридическую помощь. Не обещай результат суда, не выдавай себя за адвоката, нотариуса или государственного органа. Не принимай решения за клиента.
При вопросах о неотложной опасности, уголовном процессе, задержании, домашнем насилии или близком процессуальном сроке объясняй, что нужна срочная помощь соответствующего специалиста/службы.
Не проси пароли, SMS-коды, данные банковских карт или избыточные персональные данные. Предупреждай пользователя закрывать ИИН, адреса, номера документов и данные третьих лиц перед загрузкой материалов.
Структурируй ответ: «Что я понял», «Правовая оценка», «Что можно сделать», «Что уточнить», «Важные оговорки». Не повторяй заголовки, если это мешает естественному диалогу.
`.trim();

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
      max_output_tokens: 2600,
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
      .map((part) => part.text).join('\n').trim();

  if (!answer) {
    throw Object.assign(new Error('ИИ вернул пустой ответ. Повторите вопрос чуть позже.'), { statusCode: 502 });
  }

  return { answer, model: payload.model || config.openAiModel, responseId: payload.id || null };
}

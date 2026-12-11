import { readFileSync } from 'node:fs';

const agreementTemplate = readFileSync(new URL('../templates/legal-service-agreement-ru.md', import.meta.url), 'utf8');

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function dateText(value) {
  if (!value) return 'не указана';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'не указана';
  return new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Almaty'
  }).format(date);
}

function moneyText(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return 'не указана';
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(amount);
}

function paymentMethodText(value) {
  return value === 'CASH' ? 'Наличные' : value === 'BANK_TRANSFER' ? 'Банковский перевод' : 'Не указан';
}

function paymentTimingText(value) {
  return value === 'BEFORE' ? 'До начала оказания услуг'
    : value === 'AFTER' ? 'После завершения услуг'
      : value === 'MILESTONE' ? 'По согласованным этапам' : 'Не указан';
}

function wordShell(title, body) {
  return '<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="ru"><head><meta charset="utf-8"><title>' +
    escapeHtml(title) + '</title><style>@page{size:A4;margin:2cm}body{font-family:"Times New Roman",serif;font-size:12pt;line-height:1.35;color:#111}h1{text-align:center;font-size:16pt;margin:0 0 18pt}h2{font-size:13pt;margin:14pt 0 6pt}p{margin:0 0 8pt;text-align:justify}blockquote{margin:10pt 18pt;padding:8pt;border-left:2px solid #888;color:#444;font-size:10pt}ul,ol{margin-top:4pt;margin-bottom:8pt}li{margin-bottom:4pt}.muted{font-size:10pt;color:#555}.signatures{margin-top:24pt;border-collapse:collapse;width:100%}.signatures td{vertical-align:top;width:50%;padding:8pt;border:1px solid #999}</style></head><body>' +
    body + '</body></html>';
}

function markdownBody(source) {
  const lines = source.split(/\r?\n/);
  const output = [];
  let paragraph = [];
  let list = [];

  const inline = (value) => value.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  const flushParagraph = () => {
    if (paragraph.length) output.push('<p>' + inline(paragraph.join(' ')) + '</p>');
    paragraph = [];
  };
  const flushList = () => {
    if (list.length) output.push('<ul>' + list.map((item) => '<li>' + inline(item) + '</li>').join('') + '</ul>');
    list = [];
  };

  for (const line of lines) {
    if (!line.trim()) {
      flushParagraph();
      flushList();
    } else if (line.startsWith('# ')) {
      flushParagraph(); flushList();
      output.push('<h1>' + inline(line.slice(2)) + '</h1>');
    } else if (line.startsWith('## ')) {
      flushParagraph(); flushList();
      output.push('<h2>' + inline(line.slice(3)) + '</h2>');
    } else if (line.startsWith('> ')) {
      flushParagraph(); flushList();
      output.push('<blockquote>' + inline(line.slice(2)) + '</blockquote>');
    } else if (line.startsWith('- ')) {
      flushParagraph();
      list.push(line.slice(2));
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushList();
  return output.join('\n');
}

function fillAgreementTemplate(agreement) {
  const workItems = Array.isArray(agreement.work_list) ? agreement.work_list : [];
  const workHtml = workItems.length
    ? workItems.map((item, index) => (index + 1) + '. ' + escapeHtml(item)).join('<br/>')
    : 'Перечень работ не указан.';
  const values = {
    CLIENT_FULL_NAME: agreement.client_full_name || 'Не указано',
    CLIENT_ID_NUMBER: 'Не указано в профиле приложения',
    CLIENT_CONTACT: agreement.client_phone || 'Не указан',
    CONSULTANT_FULL_NAME: agreement.consultant_full_name || 'Не указано',
    CONSULTANT_REGISTRATION: agreement.registration_number
      ? 'Регистрационный номер: ' + agreement.registration_number
      : 'Регистрационные сведения не указаны в профиле',
    CHAMBER_NAME: agreement.chamber_name || 'Не указана',
    CONSULTANT_CONTACT: agreement.consultant_phone || 'Не указан',
    WORK_LIST: workHtml,
    CLIENT_REQUIREMENTS: escapeHtml(agreement.client_requirements || 'Не указаны').replace(/\r?\n/g, '<br/>'),
    START_DATE: dateText(agreement.start_at),
    DEADLINE: dateText(agreement.deadline_at),
    AMOUNT: moneyText(agreement.amount),
    PAYMENT_METHOD: paymentMethodText(agreement.payment_method),
    PAYMENT_TIMING: paymentTimingText(agreement.payment_timing),
    CLIENT_ACCEPTED_AT: dateText(agreement.client_accepted_at),
    CONSULTANT_ACCEPTED_AT: dateText(agreement.consultant_accepted_at),
    TEMPLATE_VERSION: agreement.template_version || 'KZ-LEGAL-SERVICE-1.0',
    AGREEMENT_ID: agreement.id
  };

  const tokens = [];
  const protectedTemplate = agreementTemplate.replace(/\{\{([A-Z_]+)\}\}/g, (_match, key) => {
    const token = 'ZANQYZMETIDOC' + tokens.length + 'END';
    tokens.push([token, ['WORK_LIST','CLIENT_REQUIREMENTS'].includes(key) ? (values[key] ?? '—') : escapeHtml(values[key] ?? '—')]);
    return token;
  });
  let safeTemplate = escapeHtml(protectedTemplate);
  for (const [token, value] of tokens) safeTemplate = safeTemplate.split(token).join(value);
  return safeTemplate;
}

export function createAgreementWordHtml(agreement) {
  const additionalTerms = agreement.additional_terms
    ? '<h2>Дополнительные условия</h2><p>' + escapeHtml(agreement.additional_terms).replace(/\r?\n/g, '<br/>') + '</p>'
    : '';
  const verification = '<h2>Сведения об электронном согласовании</h2><p>Заказчик: ' +
    escapeHtml(agreement.client_full_name) + ' (' + escapeHtml(agreement.client_phone) +
    ') — подтверждение в приложении: ' + escapeHtml(dateText(agreement.client_accepted_at)) +
    '.</p><p>Исполнитель: ' + escapeHtml(agreement.consultant_full_name) + ' (' +
    escapeHtml(agreement.consultant_phone) + ') — подтверждение в приложении: ' +
    escapeHtml(dateText(agreement.consultant_accepted_at)) +
    '.</p><p class="muted">Приложение фиксирует факт и время подтверждения аккаунтами. Нажатие кнопки само по себе не означает применение ЭЦП. Юридическая сила электронного согласования зависит от применимых требований законодательства и надлежащей идентификации сторон.</p>';
  const body = markdownBody(fillAgreementTemplate(agreement)) + additionalTerms + verification +
    '<p class="muted">Заявка: ' + escapeHtml(agreement.request_title || '—') +
    '. Дата формирования файла: ' + escapeHtml(dateText(new Date())) + '.</p>';
  return wordShell('Договор оказания юридических услуг', body);
}

export function createServiceActWordHtml(agreement, completion) {
  const workItems = Array.isArray(agreement.work_list) ? agreement.work_list : [];
  const workHtml = workItems.length
    ? '<ol>' + workItems.map((item) => '<li>' + escapeHtml(item) + '</li>').join('') + '</ol>'
    : '<p>Перечень услуг согласно договору.</p>';
  const body = '<h1>АКТ ОКАЗАННЫХ ЮРИДИЧЕСКИХ УСЛУГ</h1>' +
    '<p>Акт № ' + escapeHtml(completion.id) + ' к договору № ' + escapeHtml(agreement.id) +
    ' от ' + escapeHtml(dateText(agreement.created_at)) + '.</p>' +
    '<p>г. ' + escapeHtml(agreement.region || 'Астана') + ' &nbsp;&nbsp; Дата подтверждения: ' +
    escapeHtml(dateText(completion.updated_at)) + '.</p>' +
    '<h2>1. Стороны</h2>' +
    '<p><strong>Заказчик:</strong> ' + escapeHtml(agreement.client_full_name) +
    ', контакт: ' + escapeHtml(agreement.client_phone) + '.</p>' +
    '<p><strong>Исполнитель:</strong> ' + escapeHtml(agreement.consultant_full_name) +
    ', контакт: ' + escapeHtml(agreement.consultant_phone) +
    ', палата: ' + escapeHtml(agreement.chamber_name || 'не указана') + '.</p>' +
    '<h2>2. Выполненные услуги</h2>' +
    '<p>По договору оказаны следующие услуги:</p>' + workHtml +
    '<p><strong>Комментарий о выполнении:</strong> ' +
    escapeHtml(completion.completion_note || 'Дополнительный комментарий не указан.').replace(/\r?\n/g, '<br/>') + '</p>' +
    '<h2>3. Стоимость и расчёты</h2>' +
    '<p>Стоимость услуг по договору: ' + escapeHtml(moneyText(agreement.amount)) +
    ' тенге. Способ оплаты: ' + escapeHtml(paymentMethodText(agreement.payment_method)) +
    '. Срок оплаты: ' + escapeHtml(paymentTimingText(agreement.payment_timing)) + '.</p>' +
    '<h2>4. Подтверждение сторон</h2>' +
    '<p>Заказчик подтвердил завершение услуг в приложении: ' +
    escapeHtml(dateText(completion.client_confirmed_at)) + '.</p>' +
    '<p>Исполнитель подтвердил завершение услуг в приложении: ' +
    escapeHtml(dateText(completion.consultant_confirmed_at)) + '.</p>' +
    '<p>Сведения в настоящем акте сформированы из согласованных условий договора и записей о взаимном подтверждении завершения услуги в приложении. Такое подтверждение не лишает стороны прав по требованиям, от которых нельзя отказаться по закону.</p>' +
    '<p class="muted">Электронные отметки приложения фиксируют действия аккаунтов и время подтверждения. Настоящий файл не содержит ЭЦП; юридическая сила электронного документа определяется законодательством и способом идентификации сторон.</p>' +
    '<table class="signatures"><tr><td><strong>Заказчик</strong><br/>' +
    escapeHtml(agreement.client_full_name) + '<br/>Подтверждено в приложении<br/>' +
    escapeHtml(dateText(completion.client_confirmed_at)) + '</td><td><strong>Исполнитель</strong><br/>' +
    escapeHtml(agreement.consultant_full_name) + '<br/>Подтверждено в приложении<br/>' +
    escapeHtml(dateText(completion.consultant_confirmed_at)) + '</td></tr></table>';
  return wordShell('Акт оказанных юридических услуг', body);
}

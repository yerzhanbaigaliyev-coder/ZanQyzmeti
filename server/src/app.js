import express from 'express';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { pool, audit, inTransaction } from './db.js';
import { createToken, requireAuth, requireRole, requireVerifiedConsultant } from './security.js';
import {
  registerSchema, loginSchema, profileSchema, requestSchema,
  proposalSchema, complaintSchema, chamberSchema
} from './validation.js';
import { config } from './config.js';
import { saveProfileDocument, createDocumentSignedUrl, deleteStoredDocument } from './documentStorage.js';
import { sendPushToUser } from './firebasePush.js';
import { createFreedomPayCheckout, createProviderOrderId, getFreedomPayPaymentStatus, verifyFreedomPaySignature, parseFreedomPayXml, paymentResultXml, freedomPayEnabled } from './freedomPay.js';
import { createAgreementWordHtml, createServiceActWordHtml } from './serviceDocuments.js';

const app = express();
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false });
const helperLimiter = rateLimit({ windowMs: 60 * 1000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false });

function buildFreeHelperAnswer(question, relatedArticles = []) {
  const value = String(question || '').toLocaleLowerCase('ru');
  const kazakh = /[әғқңөұүһі]/i.test(value) || /\b(және|үшін|қалай|қандай|еңбек|жалақы|өтініш)\b/i.test(value);
  const topics = [
    {
      name: 'Семейное право',
      keys: ['развод','алименты','ребен','ребён','брак','опека','ажырас','алимент','бала','қамқор'],
      actions: ['Зафиксируйте важные даты и договорённости между сторонами.','Подготовьте документы о браке, детях, доходах и расходах, а также относящуюся к вопросу переписку.','Отдельно запишите, о чём необходимо договориться: место проживания ребёнка, содержание, порядок общения или раздел имущества.'],
      ask: 'Уточните, пожалуйста: вопрос касается развода, алиментов, определения места проживания ребёнка или раздела имущества?'
    },
    {
      name: 'Трудовое право',
      keys: ['работ','увольнен','зарплат','трудов','жұмыс','еңбек','жалақы'],
      actions: ['Сохраните трудовой договор, приказы, расчётные листы и банковские выписки.','Запишите даты работы, обращений к работодателю и получения ответов.','Направляйте обращения в письменной форме и сохраняйте подтверждение отправки.'],
      ask: 'Уточните: речь о задержке зарплаты, увольнении, отпуске, дисциплинарном взыскании или изменении условий труда?'
    },
    {
      name: 'Договоры, долги и возмещение ущерба',
      keys: ['долг','займ','заём','кредит','договор','расписк','ущерб','ақша','қарыз','несие'],
      actions: ['Соберите договор, расписку, чеки, банковские переводы и переписку.','Составьте хронологию: когда возникло обязательство, какие платежи внесены и какие требования направлялись.','Не подписывайте новые соглашения и акты, содержание которых вам непонятно.'],
      ask: 'Уточните: спор связан с возвратом долга, кредитом, нарушением договора или возмещением ущерба?'
    },
    {
      name: 'Жилищное право',
      keys: ['квартир','жиль','ипотек','аренд','тұрғын үй','пәтер'],
      actions: ['Подготовьте документы о собственности или договор аренды.','Сохраните квитанции, акты, уведомления, фотографии и переписку по спору.','Запишите, кто участвует в споре и какие действия уже предпринимались.'],
      ask: 'Уточните: вопрос касается аренды, выселения, права собственности, коммунальных услуг или ипотеки?'
    },
    {
      name: 'Административные вопросы и обращения в госорганы',
      keys: ['штраф','полици','госорган','административ','постановлен','айыппұл','полиция','әкімшілік'],
      actions: ['Сохраните постановление, протокол, уведомление и доказательство даты их получения.','Запишите орган, должностное лицо и номер документа.','Проверьте срок и порядок обжалования именно для данного вида решения: сроки могут отличаться.'],
      ask: 'Уточните: вы обжалуете штраф, действие должностного лица, отказ госоргана или другое решение?'
    },
    {
      name: 'Суд и исполнительное производство',
      keys: ['суд','иск','апелляц','исполнитель','пристав','арест','взыскан','сот','сот орындаушы','атқаруш'],
      actions: ['Подготовьте судебный акт, исполнительный документ и постановления судебного исполнителя.','Сохраните уведомления, выписки по счетам и подтверждения платежей.','Зафиксируйте даты вручения документов и ближайшие указанные в них сроки.'],
      ask: 'Уточните: дело ещё рассматривается в суде или уже исполняется судебное решение?'
    },
    {
      name: 'Права потребителей',
      keys: ['потребител','магазин','товар','услуг','возврат','сапасыз','тауар','тұтынушы'],
      actions: ['Сохраните чек, договор, гарантию, заказ и переписку с продавцом или исполнителем.','Сфотографируйте недостаток товара или зафиксируйте факт ненадлежащей услуги.','Направьте продавцу или исполнителю письменное требование и сохраните подтверждение получения.'],
      ask: 'Уточните: проблема связана с возвратом денег, некачественным товаром или ненадлежащей услугой?'
    }
  ];
  const selected = topics.find((topic) => topic.keys.some((key) => value.includes(key)));
  const title = selected?.name || (kazakh ? 'Жалпы құқықтық сұрақ' : 'Общий правовой вопрос');
  const actions = selected?.actions || [
    'Кратко запишите, что произошло, где и когда, и чего вы хотите добиться.',
    'Соберите договоры, решения, уведомления, чеки и переписку, относящиеся к ситуации.',
    'Отметьте все даты получения документов и сроки, указанные в них.',
    'Не передавайте посторонним пароли, SMS-коды и доступ к банковским приложениям.'
  ];
  const ask = selected?.ask || (kazakh
    ? 'Нақтылау үшін: мәселе қай елде болды және қандай шешімге қол жеткізгіңіз келеді?'
    : 'Чтобы подсказать следующий шаг, уточните: в какой стране произошла ситуация и какого результата вы хотите добиться?');
  const articleBlock = relatedArticles.length
    ? '\n\nМатериалы из базы знаний приложения:\n' + relatedArticles.map((item) => '• ' + item.title + (item.source_url ? ' — ' + item.source_url : '')).join('\n')
    : '';
  if (kazakh) {
    return {
      category: title,
      answer: 'Тегін көмекші — бастапқы анықтамалық ақпарат.\n\nҚазір не істеуге болады:\n' +
        actions.map((item, index) => (index + 1) + '. ' + item).join('\n') +
        '\n\nНақтылау сұрағы: ' + ask + articleBlock +
        '\n\nМаңызды: бұл автоматтандырылған анықтамалық жауап, адвокаттың немесе заң консультантының жеке қорытындысы емес. Заңның қолданыстағы редакциясын ресми дереккөзден тексеріңіз.'
    };
  }
  return {
    category: title,
    answer: 'Бесплатный помощник — справочная подсказка для первичной ориентации.\n\nЧто можно сделать сейчас:\n' +
      actions.map((item, index) => (index + 1) + '. ' + item).join('\n') +
      '\n\nУточняющий вопрос: ' + ask + articleBlock +
      '\n\nВажно: это автоматизированная справочная информация, а не индивидуальное юридическое заключение. Конкретные сроки и нормы проверяйте по действующей редакции законодательства Республики Казахстан или у квалифицированного специалиста.'
  };
}


app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: config.corsOrigins.includes('*') ? '*' : config.corsOrigins }));
app.use(express.json({ limit: '12mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

app.get('/api/health', asyncRoute(async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok', service: 'ZanQyzmeti API', database: 'connected' });
}));

app.post('/api/auth/register', authLimiter, asyncRoute(async (req, res) => {
  const data = registerSchema.parse(req.body);
  if (data.role === 'ADVOCATE' && !data.advocateLicenseNumber) {
    return res.status(400).json({ error: 'ADVOCATE_LICENSE_REQUIRED', message: 'Для регистрации адвоката укажите номер лицензии. Подтверждение выполняется выбранной палатой.' });
  }
  if (data.role === 'CHAMBER' && (!data.chamberName || !data.chamberRegion)) {
    return res.status(400).json({
      error: 'CHAMBER_DETAILS_REQUIRED',
      message: 'Для регистрации палаты укажите название и регион.'
    });
  }
  const passwordHash = await bcrypt.hash(data.password, 12);
  const created = await inTransaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO users(full_name, phone, password_hash, role)
       VALUES($1,$2,$3,$4)
       RETURNING id, full_name, phone, role, status, chamber_id`,
      [data.fullName, data.phone, passwordHash, data.role]
    );
    const user = inserted.rows[0];
    if (['CONSULTANT','ADVOCATE'].includes(user.role)) {
      let selectedChamber = null;
      if (data.chamberId) {
        const chamberResult = await client.query(
          "SELECT id, name FROM chambers WHERE id = $1 AND status <> 'INACTIVE'",
          [data.chamberId]
        );
        selectedChamber = chamberResult.rows[0] || null;
        if (!selectedChamber) throw Object.assign(new Error('Выбранная палата не найдена или неактивна.'), { statusCode: 400 });
      }
      await client.query(
        "INSERT INTO consultant_profiles(user_id, chamber_id, verification_status, membership_status, advocate_license_number, advocate_license_issued_at) VALUES($1,$2,'PENDING',$3,$4,$5)",
        [user.id, selectedChamber?.id ?? null, selectedChamber ? 'REQUESTED' : 'NONE',
          user.role === 'ADVOCATE' ? data.advocateLicenseNumber : null,
          user.role === 'ADVOCATE' ? data.advocateLicenseIssuedAt ?? null : null]
      );
      if (selectedChamber) {
        await client.query(
          "INSERT INTO chamber_memberships(chamber_id, consultant_id, initiated_by, status) VALUES($1,$2,$2,'REQUESTED')",
          [selectedChamber.id, user.id]
        );
      }
    }
    if (user.role === 'CHAMBER') {
      const chamber = await client.query(
        `INSERT INTO chambers(name, region, phone, email, registry_number, status, created_by)
         VALUES($1,$2,$3,$4,$5,'PENDING',$6)
         RETURNING id, name, region, status, registry_verified`,
        [data.chamberName, data.chamberRegion, data.chamberPhone || data.phone,
          data.chamberEmail ?? null, data.registryNumber ?? null, user.id]
      );
      const linked = await client.query(
        'UPDATE users SET chamber_id = $2 WHERE id = $1 RETURNING id, full_name, phone, role, status, chamber_id',
        [user.id, chamber.rows[0].id]
      );
      user.chamber_id = chamber.rows[0].id;
      return { user: linked.rows[0], chamber: chamber.rows[0] };
    }
    return { user, chamber: null };
  });
  const user = created.user;
  if (user.role === 'CHAMBER' && data.chamberDocuments?.length) {
    for (const doc of data.chamberDocuments) {
      const saved = await saveProfileDocument({ ownerType: 'CHAMBER', ownerId: created.chamber.id, ...doc });
      await pool.query(
        `INSERT INTO profile_documents(owner_type, owner_id, uploaded_by, document_name, mime_type, storage_path, size_bytes)
         VALUES('CHAMBER',$1,$2,$3,$4,$5,$6)`,
        [created.chamber.id, user.id, saved.name, saved.mimeType, saved.storagePath, saved.sizeBytes]
      );
    }
  }
  await audit(user.id, 'USER_SELF_REGISTERED', 'USER', user.id, { role: user.role });
  res.status(201).json({
    token: createToken(user),
    user,
    chamber: created.chamber,
    message: user.role === 'CLIENT'
      ? 'Аккаунт клиента создан. Теперь вы можете размещать заявки.'
      : user.role === 'CONSULTANT'
        ? 'Аккаунт юридического консультанта создан. Выберите палату и дождитесь внутренней проверки профиля.'
        : user.role === 'ADVOCATE'
          ? 'Аккаунт адвоката создан. Палата проверит сведения о лицензии и профессиональном профиле.'
          : 'Аккаунт палаты создан. Внутренняя проверка выполняется в приложении, без подключения к государственным реестрам.'
  });
}));

app.post('/api/auth/login', authLimiter, asyncRoute(async (req, res) => {
  const data = loginSchema.parse(req.body);
  const result = await pool.query(
    'SELECT id, full_name, phone, password_hash, role, status, chamber_id FROM users WHERE phone = $1',
    [data.phone]
  );
  const user = result.rows[0];
  if (!user || user.status !== 'ACTIVE' || !(await bcrypt.compare(data.password, user.password_hash))) {
    return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Неверный номер телефона или пароль.' });
  }
  delete user.password_hash;
  res.json({ token: createToken(user), user });
}));

app.get('/api/auth/me', requireAuth, asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT u.id, u.full_name, u.phone, u.role, u.status, u.chamber_id, u.avatar_url,
            cp.verification_status, cp.verification_note, cp.membership_status, cp.chamber_id AS consultant_chamber_id, c.name AS consultant_chamber_name, cp.registration_number, cp.city, cp.region,
            cp.experience_years, cp.specialties, cp.bio, cp.office_address, cp.service_id_number, cp.public_status,
            cp.membership_accepted_at, cp.membership_certificate_document_id, cp.advocate_license_number, cp.advocate_license_issued_at
     FROM users u LEFT JOIN consultant_profiles cp ON cp.user_id = u.id
     LEFT JOIN chambers c ON c.id = cp.chamber_id
     WHERE u.id = $1`,
    [req.user.id]
  );
  res.json({ user: result.rows[0] });
}));

app.get('/api/consultants', asyncRoute(async (_req, res) => {
  const [active, deleted] = await Promise.all([
    pool.query(
      `SELECT u.id, u.full_name, u.phone, u.avatar_url, u.role AS professional_role, cp.city, cp.region, cp.experience_years, cp.specialties, cp.bio,
              cp.registration_number, cp.membership_status, cp.verification_status, cp.office_address, cp.service_id_number, cp.public_status,
              cp.membership_accepted_at, cp.membership_certificate_document_id, cp.advocate_license_number, cp.advocate_license_issued_at, c.name AS chamber_name,
              COALESCE(rv.review_count,0)::int AS review_count,
              COALESCE(rv.average_rating,0)::numeric(4,2) AS average_rating
       FROM consultant_profiles cp
       JOIN users u ON u.id = cp.user_id
       LEFT JOIN chambers c ON c.id = cp.chamber_id
       LEFT JOIN LATERAL (
         SELECT COUNT(*) AS review_count, AVG(rating) AS average_rating
         FROM service_reviews WHERE subject_id = u.id
       ) rv ON TRUE
       WHERE u.status = 'ACTIVE' AND u.deleted_at IS NULL AND u.role IN ('CONSULTANT','ADVOCATE')
       ORDER BY COALESCE(NULLIF(BTRIM(cp.city),''), NULLIF(BTRIM(cp.region),''), 'Город не указан'), u.full_name`
    ),
    pool.query(
      `SELECT id, role AS professional_role, deleted_at
       FROM users
       WHERE deleted_at IS NOT NULL AND role IN ('CONSULTANT','ADVOCATE')
       ORDER BY deleted_at DESC
       LIMIT 100`
    )
  ]);
  res.json({ consultants: active.rows, deletedProfiles: deleted.rows });
}));



const PROFESSIONAL_RANKING_CATEGORIES = [
  { id: 'CIVIL', label: 'Гражданские дела' },
  { id: 'CRIMINAL', label: 'Уголовные дела' },
  { id: 'ADMINISTRATIVE', label: 'Административные дела' },
  { id: 'FAMILY', label: 'Семейные дела' },
  { id: 'LABOR', label: 'Трудовые споры' },
  { id: 'BUSINESS', label: 'Бизнес и корпоративное право' },
  { id: 'TAX', label: 'Налоговые вопросы' },
  { id: 'HOUSING', label: 'Жилищные споры' },
  { id: 'LAND', label: 'Земельные споры' },
  { id: 'ENFORCEMENT', label: 'Исполнительное производство' },
  { id: 'CONSUMER', label: 'Защита прав потребителей' },
  { id: 'OTHER', label: 'Другие направления' }
];

app.get('/api/rankings/professionals', requireAuth, asyncRoute(async (req, res) => {
  const category = String(req.query.category || 'CIVIL').trim().toUpperCase();
  const categoryMeta = PROFESSIONAL_RANKING_CATEGORIES.find((item) => item.id === category);
  if (!categoryMeta) {
    return res.status(400).json({
      error: 'INVALID_RANKING_CATEGORY',
      message: 'Выберите одно из доступных направлений права.',
      categories: PROFESSIONAL_RANKING_CATEGORIES
    });
  }

  const result = await pool.query(
    `WITH classified_requests AS (
       SELECT r.id AS request_id, r.assigned_consultant_id AS consultant_id,
              CASE
                WHEN LOWER(COALESCE(r.category,'')) ~ '(уголов|criminal|қылмыс|кылмыс)' THEN 'CRIMINAL'
                WHEN LOWER(COALESCE(r.category,'')) ~ '(административ|administrative|әкімшілік|акімшілік)' THEN 'ADMINISTRATIVE'
                WHEN LOWER(COALESCE(r.category,'')) ~ '(семейн|семья|family|отбас|отбасы)' THEN 'FAMILY'
                WHEN LOWER(COALESCE(r.category,'')) ~ '(труд|трудов|labor|employment|еңбек|жұмыс)' THEN 'LABOR'
                WHEN LOWER(COALESCE(r.category,'')) ~ '(налог|tax|салық|салык)' THEN 'TAX'
                WHEN LOWER(COALESCE(r.category,'')) ~ '(бизнес|корпоратив|предприним|business|corporate|кәсіпкер|касипкер)' THEN 'BUSINESS'
                WHEN LOWER(COALESCE(r.category,'')) ~ '(жилищ|жиль|аренд|housing|тұрғын|тургын|пәтер)' THEN 'HOUSING'
                WHEN LOWER(COALESCE(r.category,'')) ~ '(земел|land|жер)' THEN 'LAND'
                WHEN LOWER(COALESCE(r.category,'')) ~ '(исполнитель|пристав|взыскан|enforcement|атқар|аткар)' THEN 'ENFORCEMENT'
                WHEN LOWER(COALESCE(r.category,'')) ~ '(потребител|consumer|тұтынушы|тутынушы)' THEN 'CONSUMER'
                WHEN LOWER(COALESCE(r.category,'')) ~ '(граждан|civil|азамат)' THEN 'CIVIL'
                ELSE 'OTHER'
              END AS legal_area
       FROM service_requests r
       WHERE r.assigned_consultant_id IS NOT NULL AND r.deleted_at IS NULL
     ),
     completed_cases AS (
       SELECT sa.id AS agreement_id, sa.consultant_id, cr.request_id, cr.legal_area,
              sa.start_at, sa.deadline_at, sc.updated_at AS completed_at
       FROM service_agreements sa
       JOIN service_completions sc ON sc.agreement_id=sa.id AND sc.status='CONFIRMED'
       JOIN classified_requests cr ON cr.request_id=sa.request_id AND cr.consultant_id=sa.consultant_id
       WHERE sa.status='COMPLETED'
     ),
     case_stats AS (
       SELECT consultant_id, legal_area,
              COUNT(*)::int AS completed_services,
              COUNT(*) FILTER (WHERE completed_at <= deadline_at)::int AS on_time_services,
              ROUND(AVG(EXTRACT(EPOCH FROM (completed_at-start_at))/86400.0)::numeric,2) AS average_duration_days
       FROM completed_cases
       GROUP BY consultant_id, legal_area
     ),
     review_stats AS (
       SELECT cc.consultant_id, cc.legal_area,
              COUNT(*)::int AS review_count,
              ROUND(AVG(rv.rating)::numeric,2) AS average_rating,
              COUNT(*) FILTER (WHERE rv.rating >= 8)::int AS positive_reviews_count,
              ROUND(AVG((COALESCE(rv.quality_score,rv.rating)+COALESCE(rv.result_score,rv.rating))/2.0)::numeric,2)
                AS good_faith_average
       FROM completed_cases cc
       JOIN service_reviews rv ON rv.request_id=cc.request_id AND rv.subject_id=cc.consultant_id
       JOIN users reviewer ON reviewer.id=rv.reviewer_id AND reviewer.role='CLIENT'
       GROUP BY cc.consultant_id, cc.legal_area
     ),
     gratitude_stats AS (
       SELECT cc.consultant_id, cc.legal_area, COUNT(g.id)::int AS gratitude_count
       FROM completed_cases cc
       LEFT JOIN service_gratitudes g
         ON g.request_id=cc.request_id AND g.consultant_id=cc.consultant_id
       GROUP BY cc.consultant_id, cc.legal_area
     ),
     complaint_stats AS (
       SELECT cr.consultant_id, cr.legal_area,
              COUNT(c.id)::int AS complaint_count,
              COUNT(c.id) FILTER (WHERE c.decision_outcome='VIOLATION_CONFIRMED')::int
                AS confirmed_violation_count
       FROM classified_requests cr
       LEFT JOIN complaints c
         ON c.request_id=cr.request_id AND c.respondent_consultant_id=cr.consultant_id
       GROUP BY cr.consultant_id, cr.legal_area
     )
     SELECT u.id, u.full_name, u.avatar_url, u.role AS professional_role,
            cp.region, cp.experience_years, cp.specialties, ch.name AS chamber_name,
            cs.completed_services, cs.on_time_services, cs.average_duration_days,
            COALESCE(rv.review_count,0)::int AS review_count,
            COALESCE(rv.average_rating,0)::numeric(5,2) AS average_rating,
            COALESCE(rv.positive_reviews_count,0)::int AS positive_reviews_count,
            COALESCE(rv.good_faith_average,0)::numeric(5,2) AS good_faith_average,
            COALESCE(gs.gratitude_count,0)::int AS gratitude_count,
            COALESCE(cps.complaint_count,0)::int AS complaint_count,
            COALESCE(cps.confirmed_violation_count,0)::int AS confirmed_violation_count
     FROM case_stats cs
     JOIN users u ON u.id=cs.consultant_id AND u.status='ACTIVE'
       AND u.role IN ('CONSULTANT','ADVOCATE')
     JOIN consultant_profiles cp ON cp.user_id=u.id
       AND cp.verification_status='VERIFIED'
       AND cp.membership_status='ACTIVE'
     LEFT JOIN chambers ch ON ch.id=cp.chamber_id
     LEFT JOIN review_stats rv ON rv.consultant_id=cs.consultant_id AND rv.legal_area=cs.legal_area
     LEFT JOIN gratitude_stats gs ON gs.consultant_id=cs.consultant_id AND gs.legal_area=cs.legal_area
     LEFT JOIN complaint_stats cps ON cps.consultant_id=cs.consultant_id AND cps.legal_area=cs.legal_area
     WHERE cs.legal_area=$1
     ORDER BY u.full_name`,
    [category]
  );

  const ranked = result.rows.map((row) => {
    const completed = Number(row.completed_services || 0);
    const reviews = Number(row.review_count || 0);
    const averageRating = Number(row.average_rating || 0);
    const positiveRate = reviews ? Number(row.positive_reviews_count || 0) / reviews * 100 : 0;
    const onTimeRate = completed ? Number(row.on_time_services || 0) / completed * 100 : 0;
    const goodFaith = reviews ? Number(row.good_faith_average || 0) * 10 : 50;
    const gratitudeRate = completed
      ? Math.min(100, Number(row.gratitude_count || 0) / completed * 100)
      : 0;
    // Only a substantiated chamber finding reduces this component. An allegation or rejected complaint does not.
    const discipline = completed
      ? Math.max(0, 100 - Number(row.confirmed_violation_count || 0) / completed * 100)
      : 100;
    const score = (
      averageRating * 10 * 0.25 +
      positiveRate * 0.25 +
      onTimeRate * 0.15 +
      goodFaith * 0.20 +
      gratitudeRate * 0.10 +
      discipline * 0.05
    );
    return {
      ...row,
      completed_services: completed,
      review_count: reviews,
      average_rating: averageRating,
      positive_rate: Math.round(positiveRate * 10) / 10,
      on_time_rate: Math.round(onTimeRate * 10) / 10,
      good_faith_score: Math.round(goodFaith * 10) / 10,
      gratitude_rate: Math.round(gratitudeRate * 10) / 10,
      discipline_score: Math.round(discipline * 10) / 10,
      ranking_score: Math.round(score * 10) / 10,
      rankable: completed >= 3 && reviews >= 3,
      minimum_sample: { completed_services: 3, client_reviews: 3 }
    };
  }).sort((a, b) =>
    Number(b.rankable) - Number(a.rankable) ||
    b.ranking_score - a.ranking_score ||
    b.completed_services - a.completed_services ||
    a.full_name.localeCompare(b.full_name, 'ru')
  );

  let position = 0;
  const rankings = ranked.map((item) => ({
    ...item,
    position: item.rankable ? ++position : null
  }));

  res.json({
    category: categoryMeta,
    categories: PROFESSIONAL_RANKING_CATEGORIES,
    country: 'Казахстан',
    rankings,
    methodology: {
      scale: '0–100 баллов',
      minimum: 'Для места в рейтинге требуется не менее 3 взаимно подтверждённых завершённых услуг и 3 отзывов клиентов.',
      weights: [
        { key: 'client_rating', label: 'Средняя оценка клиентов', weight: 25 },
        { key: 'positive_work', label: 'Доля положительных отзывов (8–10 из 10)', weight: 25 },
        { key: 'speed', label: 'Завершение услуг в срок', weight: 15 },
        { key: 'good_faith', label: 'Оценки качества и соответствия результата договору', weight: 20 },
        { key: 'gratitude', label: 'Благодарности клиентов относительно завершённых услуг', weight: 10 },
        { key: 'discipline', label: 'Отсутствие подтверждённых палатой нарушений', weight: 5 }
      ],
      complaint_rule: 'Количество жалоб показывается отдельно. Снижение рейтинга происходит только по жалобам с итогом VIOLATION_CONFIRMED. Новые, рассматриваемые, отклонённые и жалобы без подтверждённого нарушения сами по себе баллы не снижают.',
      scope: 'Рейтинг рассчитывается по проверенным данным, зарегистрированным на платформе, а не по всем юристам страны. Это информационный рейтинг платформы, не государственная аттестация и не гарантия исхода дела.'
    }
  });
}));

app.get('/api/direct-chats', requireAuth, asyncRoute(async (req,res) => {
  const result = await pool.query(
    `SELECT dc.id, other.id AS other_user_id, other.full_name AS other_name,
            other.role AS other_role, other.deleted_at AS other_deleted_at, ch.name AS chamber_name,
            latest.body AS last_message, latest.created_at AS last_message_at,
            COALESCE(unread.unread_count,0)::int AS unread_count
     FROM direct_conversations dc
     JOIN users other ON other.id = CASE WHEN dc.participant_one_id=$1 THEN dc.participant_two_id ELSE dc.participant_one_id END
     LEFT JOIN consultant_profiles cp ON cp.user_id=other.id
     LEFT JOIN chambers ch ON ch.id=cp.chamber_id
     LEFT JOIN LATERAL (SELECT body,created_at FROM direct_messages WHERE conversation_id=dc.id ORDER BY created_at DESC LIMIT 1) latest ON TRUE
     LEFT JOIN LATERAL (SELECT COUNT(*)::int AS unread_count FROM direct_messages WHERE conversation_id=dc.id AND recipient_id=$1 AND read_at IS NULL) unread ON TRUE
     WHERE dc.participant_one_id=$1 OR dc.participant_two_id=$1
     ORDER BY COALESCE(latest.created_at,dc.updated_at) DESC`,
    [req.user.id]
  );
  res.json({conversations:result.rows});
}));

app.post('/api/direct-chats', requireAuth, asyncRoute(async (req,res) => {
  const consultantId = String(req.body?.consultantId || '').trim();
  if (!consultantId || consultantId === req.user.id) return res.status(400).json({error:'INVALID_RECIPIENT'});
  const target = await pool.query("SELECT id,full_name,role FROM users WHERE id=$1 AND status='ACTIVE' AND role IN ('CONSULTANT','ADVOCATE')",[consultantId]);
  if (!target.rows[0]) return res.status(404).json({error:'PROFESSIONAL_NOT_FOUND'});
  const created = await pool.query(
    `INSERT INTO direct_conversations(participant_one_id,participant_two_id)
     VALUES(LEAST($1::uuid,$2::uuid),GREATEST($1::uuid,$2::uuid))
     ON CONFLICT(participant_one_id,participant_two_id) DO UPDATE SET updated_at=NOW()
     RETURNING id`,
    [req.user.id,consultantId]
  );
  const chamber = await pool.query(
    `SELECT ch.name AS chamber_name FROM consultant_profiles cp
     LEFT JOIN chambers ch ON ch.id=cp.chamber_id WHERE cp.user_id=$1`,
    [consultantId]
  );
  res.status(201).json({conversation:{id:created.rows[0].id,other_user_id:target.rows[0].id,
    other_name:target.rows[0].full_name,other_role:target.rows[0].role,chamber_name:chamber.rows[0]?.chamber_name || null}});
}));

app.get('/api/direct-chats/:id/messages', requireAuth, asyncRoute(async (req,res) => {
  const membership = await pool.query(
    `SELECT id FROM direct_conversations WHERE id=$1 AND (participant_one_id=$2 OR participant_two_id=$2)`,
    [req.params.id,req.user.id]
  );
  if (!membership.rows[0]) return res.status(404).json({error:'DIRECT_CHAT_NOT_FOUND'});
  await pool.query(`UPDATE direct_messages SET read_at=NOW() WHERE conversation_id=$1 AND recipient_id=$2 AND read_at IS NULL`,[req.params.id,req.user.id]);
  const result = await pool.query(
    `SELECT m.id,m.conversation_id,m.sender_id,m.recipient_id,m.body,m.created_at,m.read_at,u.full_name AS sender_name,
            a.id AS attachment_id,a.file_name AS attachment_name,a.mime_type AS attachment_mime,a.storage_path
     FROM direct_messages m JOIN users u ON u.id=m.sender_id
     LEFT JOIN direct_message_attachments a ON a.direct_message_id=m.id
     WHERE m.conversation_id=$1 ORDER BY m.created_at ASC LIMIT 500`,
    [req.params.id]
  );
  const messages=[];
  for(const row of result.rows) {
    const item={...row};
    if(row.attachment_id && row.storage_path) {
      item.attachment_url=await createDocumentSignedUrl(row.storage_path,300);
    }
    delete item.storage_path;
    messages.push(item);
  }
  res.json({messages});
}));

app.post('/api/direct-chats/:id/messages', requireAuth, asyncRoute(async (req,res) => {
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  if (!body || body.length > 5000) return res.status(400).json({error:'INVALID_MESSAGE'});
  const conversation = await pool.query(
    `SELECT id,participant_one_id,participant_two_id FROM direct_conversations
     WHERE id=$1 AND (participant_one_id=$2 OR participant_two_id=$2)`,
    [req.params.id,req.user.id]
  );
  const item = conversation.rows[0];
  if (!item) return res.status(404).json({error:'DIRECT_CHAT_NOT_FOUND'});
  const recipientId = item.participant_one_id === req.user.id ? item.participant_two_id : item.participant_one_id;
  const recipient = await pool.query("SELECT status,deleted_at FROM users WHERE id=$1", [recipientId]);
  if (!recipient.rows[0] || recipient.rows[0].status !== 'ACTIVE' || recipient.rows[0].deleted_at) {
    return res.status(410).json({
      error: 'RECIPIENT_PROFILE_DELETED',
      message: 'Пользователь удалил профиль. Отправка новых сообщений недоступна.'
    });
  }
  const saved = await pool.query(
    `INSERT INTO direct_messages(conversation_id,sender_id,recipient_id,body)
     VALUES($1,$2,$3,$4) RETURNING id,conversation_id,sender_id,recipient_id,body,created_at,read_at`,
    [item.id,req.user.id,recipientId,body]
  );
  await pool.query('UPDATE direct_conversations SET updated_at=NOW() WHERE id=$1',[item.id]);
  await pool.query(`INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id)
    VALUES($1,'DIRECT_CHAT_MESSAGE','Новое личное сообщение',$2,'DIRECT_CHAT',$3)`,[recipientId,body.slice(0,180),item.id]);
  await audit(req.user.id,'DIRECT_CHAT_MESSAGE_SENT','DIRECT_CHAT',item.id);
  res.status(201).json({message:saved.rows[0]});
}));



app.post('/api/direct-chats/:id/messages/attachment', requireAuth, asyncRoute(async (req,res) => {
  const membership=await pool.query(
    `SELECT id,participant_one_id,participant_two_id FROM direct_conversations
     WHERE id=$1 AND (participant_one_id=$2 OR participant_two_id=$2)`,
    [req.params.id,req.user.id]
  );
  const conversation=membership.rows[0];
  if(!conversation) return res.status(404).json({error:'DIRECT_CHAT_NOT_FOUND'});
  const name=String(req.body?.name || 'Вложение').trim().slice(0,180);
  const mimeType=String(req.body?.mimeType || '').toLowerCase();
  const base64=req.body?.base64;
  if(!name || typeof base64!=='string' || !['application/pdf','image/jpeg','image/png'].includes(mimeType)) {
    return res.status(400).json({error:'INVALID_ATTACHMENT',message:'Поддерживаются PDF, JPG и PNG.'});
  }

  const recipientId=conversation.participant_one_id===req.user.id
    ? conversation.participant_two_id : conversation.participant_one_id;
  const saved=await saveProfileDocument({
    ownerType:'DIRECT_CHAT',ownerId:conversation.id,name,mimeType,base64
  });
  try {
    const message=await pool.query(
      `INSERT INTO direct_messages(conversation_id,sender_id,recipient_id,body)
       VALUES($1,$2,$3,$4) RETURNING id,conversation_id,sender_id,recipient_id,body,created_at,read_at`,
      [conversation.id,req.user.id,recipientId,'📎 '+saved.name]
    );
    const attachment=await pool.query(
      `INSERT INTO direct_message_attachments(direct_message_id,conversation_id,uploaded_by,file_name,mime_type,storage_path,size_bytes)
       VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,file_name,mime_type`,
      [message.rows[0].id,conversation.id,req.user.id,saved.name,saved.mimeType,saved.storagePath,saved.sizeBytes]
    );
    await pool.query('UPDATE direct_conversations SET updated_at=NOW() WHERE id=$1',[conversation.id]);
    await pool.query(
      `INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id)
       VALUES($1,'DIRECT_CHAT_MESSAGE','Файл в личном чате',$2,'DIRECT_CHAT',$3)`,
      [recipientId,saved.name,conversation.id]
    );
    await audit(req.user.id,'DIRECT_CHAT_ATTACHMENT_SENT','DIRECT_CHAT',conversation.id,{mimeType:saved.mimeType,sizeBytes:saved.sizeBytes});
    res.status(201).json({
      message:{
        ...message.rows[0],
        attachment_id:attachment.rows[0].id,
        attachment_name:attachment.rows[0].file_name,
        attachment_mime:attachment.rows[0].mime_type,
        attachment_url:await createDocumentSignedUrl(saved.storagePath,300)
      }
    });
  } catch(error) {
    await deleteStoredDocument(saved.storagePath).catch(()=>{});
    throw error;
  }
}));

app.delete('/api/direct-chat-attachments/:id', requireAuth, asyncRoute(async (req,res) => {
  const found=await pool.query(
    `SELECT a.id,a.storage_path,a.direct_message_id,a.uploaded_by,a.conversation_id
     FROM direct_message_attachments a
     JOIN direct_conversations dc ON dc.id=a.conversation_id
     WHERE a.id=$1 AND (dc.participant_one_id=$2 OR dc.participant_two_id=$2)`,
    [req.params.id,req.user.id]
  );
  const attachment=found.rows[0];
  if(!attachment || attachment.uploaded_by!==req.user.id) {
    return res.status(404).json({error:'DIRECT_ATTACHMENT_NOT_FOUND',message:'Файл не найден или вы не можете его удалить.'});
  }
  await deleteStoredDocument(attachment.storage_path);
  await pool.query('DELETE FROM direct_messages WHERE id=$1',[attachment.direct_message_id]);
  await audit(req.user.id,'DIRECT_CHAT_ATTACHMENT_DELETED','DIRECT_CHAT',attachment.conversation_id);
  res.json({message:'Вложение удалено из переписки.'});
}));

app.get('/api/messages/unread-count', requireAuth, asyncRoute(async (req,res) => {
  const result = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM direct_messages dm
        WHERE dm.recipient_id=$1 AND dm.read_at IS NULL)::int AS direct_messages_count,
       (SELECT COUNT(*) FROM service_messages sm
        JOIN service_requests sr ON sr.id=sm.request_id
        WHERE (sr.client_id=$1 OR sr.assigned_consultant_id=$1)
          AND sm.sender_id<>$1
          AND NOT EXISTS (SELECT 1 FROM service_message_reads mr WHERE mr.message_id=sm.id AND mr.user_id=$1)
       )::int AS service_messages_count,
       (SELECT COUNT(*) FROM complaint_messages cm
        JOIN complaints co ON co.id=cm.complaint_id
        WHERE cm.sender_id<>$1 AND co.status<>'NEW'
          AND (co.client_id=$1 OR co.respondent_consultant_id=$1 OR EXISTS (
            SELECT 1 FROM users cu WHERE cu.id=$1 AND cu.role='CHAMBER' AND cu.chamber_id=co.chamber_id
          ))
          AND NOT EXISTS (SELECT 1 FROM complaint_message_reads cr WHERE cr.message_id=cm.id AND cr.user_id=$1)
       )::int AS complaint_messages_count,
       (SELECT COUNT(*) FROM chamber_consultant_messages ccm
        WHERE ccm.sender_id<>$1
          AND (($2='CHAMBER' AND ccm.chamber_id=$3)
            OR ($2 IN ('CONSULTANT','ADVOCATE') AND ccm.consultant_id=$1))
          AND NOT EXISTS (
            SELECT 1 FROM chamber_consultant_message_reads cmr
            WHERE cmr.message_id=ccm.id AND cmr.user_id=$1
          ))::int AS chamber_messages_count`,
    [req.user.id,req.user.role,req.user.chamber_id || null]
  );
  const counts = result.rows[0] || {};
  const direct = Number(counts.direct_messages_count || 0);
  const service = Number(counts.service_messages_count || 0);
  const complaints = Number(counts.complaint_messages_count || 0);
  const chamber = Number(counts.chamber_messages_count || 0);
  res.json({
    direct_messages_count:direct,
    service_messages_count:service,
    complaint_messages_count:complaints,
    chamber_messages_count:chamber,
    total:direct+service+complaints+chamber
  });
}));

app.put('/api/consultants/me', requireAuth, requireRole('CONSULTANT','ADVOCATE'), asyncRoute(async (req, res) => {
  const data = profileSchema.parse(req.body);
  const result = await pool.query(
    `UPDATE consultant_profiles SET
       registration_number = COALESCE($2, registration_number),
       region = COALESCE($3, region),
       experience_years = COALESCE($4, experience_years),
       specialties = COALESCE($5, specialties),
       bio = COALESCE($6, bio),
       office_address = COALESCE($7, office_address),
       service_id_number = COALESCE($8, service_id_number),
       advocate_license_number = COALESCE($10, advocate_license_number),
       advocate_license_issued_at = COALESCE($11::date, advocate_license_issued_at),
       public_status = COALESCE($9, public_status),
       city = COALESCE($12, city),
       updated_at = NOW()
     WHERE user_id = $1
     RETURNING user_id, registration_number, city, region, experience_years, specialties, bio, office_address,
               service_id_number, advocate_license_number, advocate_license_issued_at, public_status, membership_accepted_at, membership_certificate_document_id, verification_status, verification_note`,
    [req.user.id, data.registrationNumber ?? null, data.region ?? null,
      data.experienceYears ?? null, data.specialties ?? null, data.bio ?? null,
      data.officeAddress ?? null, data.serviceIdNumber ?? null, data.publicStatus ?? null,
      data.advocateLicenseNumber ?? null, data.advocateLicenseIssuedAt ?? null, data.city ?? null]
  );
  await audit(req.user.id, 'CONSULTANT_PROFILE_UPDATED', 'CONSULTANT', req.user.id);
  res.json({ profile: result.rows[0], message: 'Изменения профиля сохранены.' });
}));


app.post('/api/consultants/me/membership-certificate', requireAuth, requireRole('CONSULTANT','ADVOCATE'), asyncRoute(async (req,res) => {
  const mimeType=req.body?.mimeType;
  const base64=req.body?.base64;
  if(!['application/pdf','image/jpeg','image/png'].includes(mimeType) || typeof base64!=='string')
    return res.status(400).json({error:'INVALID_CERTIFICATE',message:'Выписка должна быть в формате PDF, JPG или PNG.'});
  const member=await pool.query(
    "SELECT chamber_id,membership_status,membership_accepted_at FROM consultant_profiles WHERE user_id=$1",
    [req.user.id]
  );
  if(!member.rows[0] || member.rows[0].membership_status!=='ACTIVE' || !member.rows[0].chamber_id)
    return res.status(409).json({error:'ACTIVE_MEMBERSHIP_REQUIRED',message:'Прикрепить выписку о членстве можно после подтверждения членства палатой.'});
  const saved=await saveProfileDocument({ownerType:'CONSULTANT',ownerId:req.user.id,name:'Выписка о членстве в палате',mimeType,base64});
  const doc=await pool.query(
    `INSERT INTO profile_documents(owner_type,owner_id,uploaded_by,document_name,mime_type,storage_path,size_bytes,visibility)
     VALUES('CONSULTANT',$1,$1,'Выписка о членстве в палате',$2,$3,$4,'PUBLIC')
     RETURNING id,document_name,mime_type,size_bytes,created_at`,
    [req.user.id,saved.mimeType,saved.storagePath,saved.sizeBytes]
  );
  await pool.query('UPDATE consultant_profiles SET membership_certificate_document_id=$2,updated_at=NOW() WHERE user_id=$1',[req.user.id,doc.rows[0].id]);
  await audit(req.user.id,'MEMBERSHIP_CERTIFICATE_UPLOADED','CONSULTANT',req.user.id,{documentId:doc.rows[0].id});
  res.status(201).json({document:doc.rows[0],membershipAcceptedAt:member.rows[0].membership_accepted_at,
    message:'Выписка о членстве добавлена в общедоступную карточку юриста.'});
}));

app.post('/api/profile/documents', requireAuth, asyncRoute(async (req,res) => {
  const ownerType = req.user.role === 'CHAMBER' ? 'CHAMBER' : req.user.role === 'ADVOCATE' ? 'CONSULTANT' : req.user.role;
  if (!['CLIENT','CONSULTANT','ADVOCATE','CHAMBER'].includes(ownerType)) return res.status(403).json({error:'PROFILE_DOCUMENTS_NOT_ALLOWED'});
  const ownerId = ownerType === 'CHAMBER' ? req.user.chamber_id : req.user.id;
  if (!ownerId) return res.status(400).json({error:'PROFILE_NOT_READY'});
  const docs = Array.isArray(req.body?.documents) ? req.body.documents : [];
  if (!docs.length || docs.length > 5) return res.status(400).json({error:'DOCUMENT_COUNT',message:'Можно добавить от 1 до 5 документов за один раз.'});
  const savedDocs=[];
  for (const doc of docs) {
    if (!doc || typeof doc.name !== 'string' || typeof doc.mimeType !== 'string' || typeof doc.base64 !== 'string') return res.status(400).json({error:'INVALID_DOCUMENT'});
    const saved=await saveProfileDocument({ownerType,ownerId,...doc});
    const visibility = ownerType === 'CLIENT' ? 'PRIVATE' : 'PUBLIC';
    const row=await pool.query(
      `INSERT INTO profile_documents(owner_type,owner_id,uploaded_by,document_name,mime_type,storage_path,size_bytes,visibility)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id,document_name,mime_type,size_bytes,visibility,created_at`,
      [ownerType,ownerId,req.user.id,saved.name,saved.mimeType,saved.storagePath,saved.sizeBytes,visibility]
    );
    savedDocs.push(row.rows[0]);
  }
  await audit(req.user.id,'PROFILE_DOCUMENTS_UPLOADED','PROFILE',ownerId,{count:savedDocs.length,ownerType});
  res.status(201).json({documents:savedDocs,message:'Документы добавлены в профиль.'});
}));

app.post('/api/profile/avatar', requireAuth, asyncRoute(async (req,res) => {
  if (!['CLIENT','CONSULTANT','ADVOCATE','CHAMBER'].includes(req.user.role)) return res.status(403).json({error:'AVATAR_NOT_ALLOWED'});
  const mimeType = req.body?.mimeType;
  const base64 = req.body?.base64;
  if (!['image/jpeg','image/png'].includes(mimeType) || typeof base64 !== 'string') return res.status(400).json({error:'INVALID_AVATAR',message:'Выберите фотографию JPG или PNG.'});
  const ownerId = req.user.role === 'CHAMBER' ? req.user.chamber_id : req.user.id;
  if (!ownerId) return res.status(400).json({error:'PROFILE_NOT_READY'});
  const previous=await pool.query('SELECT avatar_url FROM users WHERE id=$1',[req.user.id]);
  const saved = await saveProfileDocument({ownerType:'AVATAR',ownerId,name:'avatar',mimeType,base64});
  await pool.query('UPDATE users SET avatar_url=$2 WHERE id=$1',[req.user.id,saved.storagePath]);
  if(previous.rows[0]?.avatar_url) await deleteStoredDocument(previous.rows[0].avatar_url);
  await audit(req.user.id,'PROFILE_AVATAR_UPDATED','USER',req.user.id);
  const url = await createDocumentSignedUrl(saved.storagePath,3600);
  res.status(201).json({message:'Фотография профиля сохранена.',avatarPath:saved.storagePath,url});
}));

app.get('/api/profiles/:id/avatar/url', requireAuth, asyncRoute(async (req,res) => {
  const result = await pool.query("SELECT avatar_url FROM users WHERE id=$1 AND status='ACTIVE' AND role IN ('CONSULTANT','ADVOCATE')", [req.params.id]);
  const storagePath = result.rows[0]?.avatar_url;
  if (!storagePath) return res.status(404).json({error:'AVATAR_NOT_FOUND',message:'Фото не добавлено.'});
  const url = await createDocumentSignedUrl(storagePath,3600);
  res.json({url,expiresIn:3600});
}));

app.get('/api/profile/avatar/url', requireAuth, asyncRoute(async (req,res) => {
  const result = await pool.query('SELECT avatar_url FROM users WHERE id=$1',[req.user.id]);
  const storagePath = result.rows[0]?.avatar_url;
  if (!storagePath) return res.status(404).json({error:'AVATAR_NOT_FOUND',message:'Фото профиля ещё не добавлено.'});
  const url = await createDocumentSignedUrl(storagePath,3600);
  res.json({url,expiresIn:3600});
}));

app.get('/api/my/documents', requireAuth, asyncRoute(async (req,res) => {
  const ownerType=req.user.role==='CHAMBER'?'CHAMBER':req.user.role==='ADVOCATE'?'CONSULTANT':req.user.role;
  const ownerId=ownerType==='CHAMBER'?req.user.chamber_id:req.user.id;
  if (!ownerId) return res.json({documents:[]});
  const result=await pool.query(
    `SELECT id,document_name,mime_type,size_bytes,visibility,created_at
     FROM profile_documents WHERE owner_type=$1 AND owner_id=$2 ORDER BY created_at DESC`,
    [ownerType,ownerId]
  );
  res.json({documents:result.rows});
}));

// Consultant profile documents: authenticated consultants manage their own files;
 // public profile readers can view only documents marked PUBLIC.
app.post('/api/consultants/me/documents', requireAuth, requireRole('CONSULTANT','ADVOCATE'), asyncRoute(async (req,res) => {
  const docs = Array.isArray(req.body?.documents) ? req.body.documents : [];
  if (!docs.length || docs.length > 5) return res.status(400).json({ error:'DOCUMENT_COUNT', message:'Можно добавить от 1 до 5 документов за один раз.' });
  const savedDocs = [];
  for (const doc of docs) {
    if (!doc || typeof doc.name !== 'string' || typeof doc.mimeType !== 'string' || typeof doc.base64 !== 'string') {
      return res.status(400).json({ error:'INVALID_DOCUMENT', message:'Проверьте файл, название и формат.' });
    }
    const saved = await saveProfileDocument({ ownerType:'CONSULTANT', ownerId:req.user.id, ...doc });
    const row = await pool.query(
      `INSERT INTO profile_documents(owner_type, owner_id, uploaded_by, document_name, mime_type, storage_path, size_bytes)
       VALUES('CONSULTANT',$1,$1,$2,$3,$4,$5)
       RETURNING id, document_name, mime_type, size_bytes, visibility, created_at`,
      [req.user.id, saved.name, saved.mimeType, saved.storagePath, saved.sizeBytes]
    );
    savedDocs.push(row.rows[0]);
  }
  await audit(req.user.id,'CONSULTANT_DOCUMENTS_UPLOADED','CONSULTANT',req.user.id,{count:savedDocs.length});
  res.status(201).json({ documents:savedDocs, message:'Документы добавлены в профиль. Клиенты смогут их просматривать.' });
}));

app.post('/api/chamber/documents', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req,res) => {
  if (!req.user.chamber_id) return res.status(403).json({error:'CHAMBER_NOT_LINKED'});
  const docs = Array.isArray(req.body?.documents) ? req.body.documents : [];
  if (!docs.length || docs.length > 5) return res.status(400).json({error:'DOCUMENT_COUNT',message:'Можно добавить от 1 до 5 документов.'});
  const savedDocs=[];
  for (const doc of docs) {
    if (!doc || typeof doc.name !== 'string' || typeof doc.mimeType !== 'string' || typeof doc.base64 !== 'string') {
      return res.status(400).json({error:'INVALID_DOCUMENT',message:'Проверьте файл, название и формат.'});
    }
    const saved=await saveProfileDocument({ownerType:'CHAMBER',ownerId:req.user.chamber_id,...doc});
    const row=await pool.query(
      `INSERT INTO profile_documents(owner_type,owner_id,uploaded_by,document_name,mime_type,storage_path,size_bytes)
       VALUES('CHAMBER',$1,$2,$3,$4,$5,$6)
       RETURNING id,document_name,mime_type,size_bytes,visibility,created_at`,
      [req.user.chamber_id,req.user.id,saved.name,saved.mimeType,saved.storagePath,saved.sizeBytes]
    );
    savedDocs.push(row.rows[0]);
  }
  await audit(req.user.id,'CHAMBER_DOCUMENTS_UPLOADED','CHAMBER',req.user.chamber_id,{count:savedDocs.length});
  res.status(201).json({documents:savedDocs,message:'Документы палаты добавлены.'});
}));

app.get('/api/profiles/:id/documents', asyncRoute(async (req,res) => {
  const owner=await pool.query("SELECT id, role FROM users WHERE id=$1 AND role IN ('CLIENT','CONSULTANT','ADVOCATE') AND status='ACTIVE'",[req.params.id]);
  if(!owner.rows[0]) return res.status(404).json({error:'PROFILE_NOT_FOUND'});
  const ownerType = owner.rows[0].role === 'ADVOCATE' ? 'CONSULTANT' : owner.rows[0].role;
  const result=await pool.query(
    `SELECT d.id,d.document_name,d.mime_type,d.size_bytes,d.created_at,
            (d.id=cp.membership_certificate_document_id) AS is_membership_certificate
     FROM profile_documents d
     LEFT JOIN consultant_profiles cp ON cp.user_id=d.owner_id AND d.owner_type='CONSULTANT'
     WHERE d.owner_type=$2 AND d.owner_id=$1 AND d.visibility='PUBLIC'
     ORDER BY (d.id=cp.membership_certificate_document_id) DESC,d.created_at DESC`,[req.params.id,ownerType]);
  res.json({documents:result.rows});
}));

app.get('/api/chambers/:id/documents', asyncRoute(async (req,res) => {
  const result=await pool.query(
    `SELECT d.id,d.document_name,d.mime_type,d.size_bytes,d.created_at
     FROM profile_documents d JOIN chambers c ON c.id=d.owner_id
     WHERE d.owner_type='CHAMBER' AND d.owner_id=$1 AND d.visibility='PUBLIC' AND c.status <> 'INACTIVE'
     ORDER BY d.created_at DESC`,[req.params.id]);
  res.json({documents:result.rows});
}));

app.delete('/api/profile-documents/:id', requireAuth, asyncRoute(async (req,res) => {
  const ownerType=req.user.role==='CHAMBER'?'CHAMBER':req.user.role==='ADVOCATE'?'CONSULTANT':req.user.role;
  const ownerId=ownerType==='CHAMBER'?req.user.chamber_id:req.user.id;
  const found=await pool.query('SELECT id,storage_path FROM profile_documents WHERE id=$1 AND owner_type=$2 AND owner_id=$3',[req.params.id,ownerType,ownerId]);
  if(!found.rows[0]) return res.status(404).json({error:'DOCUMENT_NOT_FOUND',message:'Документ не найден в вашем профиле.'});
  await deleteStoredDocument(found.rows[0].storage_path);
  await pool.query('DELETE FROM profile_documents WHERE id=$1',[req.params.id]);
  await audit(req.user.id,'PROFILE_DOCUMENT_DELETED','PROFILE_DOCUMENT',req.params.id);
  res.json({message:'Документ удалён.'});
}));

app.delete('/api/profile/avatar', requireAuth, asyncRoute(async (req,res) => {
  const found=await pool.query('SELECT avatar_url FROM users WHERE id=$1',[req.user.id]);
  const storagePath=found.rows[0]?.avatar_url;
  if(storagePath) await deleteStoredDocument(storagePath);
  await pool.query('UPDATE users SET avatar_url=NULL,updated_at=NOW() WHERE id=$1',[req.user.id]);
  res.json({message:'Фотография профиля удалена.'});
}));

app.get('/api/profile-documents/:id/url', requireAuth, asyncRoute(async (req,res) => {
  const ownerType=req.user.role==='CHAMBER'?'CHAMBER':req.user.role==='ADVOCATE'?'CONSULTANT':req.user.role;
  const ownerId=ownerType==='CHAMBER'?req.user.chamber_id:req.user.id;
  const result=await pool.query(
    `SELECT storage_path FROM profile_documents
     WHERE id=$1 AND (visibility='PUBLIC' OR (owner_type=$2 AND owner_id=$3))`,
    [req.params.id,ownerType,ownerId]
  );
  if(!result.rows[0]) return res.status(404).json({error:'DOCUMENT_NOT_FOUND'});
  const url=await createDocumentSignedUrl(result.rows[0].storage_path,300);
  res.json({url,expiresIn:300});
}));

app.get('/api/profile-documents/:id/open', requireAuth, asyncRoute(async (req,res) => {
  const ownerType=req.user.role==='CHAMBER'?'CHAMBER':req.user.role;
  const ownerId=ownerType==='CHAMBER'?req.user.chamber_id:req.user.id;
  const result=await pool.query(
    `SELECT storage_path FROM profile_documents
     WHERE id=$1 AND (visibility='PUBLIC' OR (owner_type=$2 AND owner_id=$3))`,
    [req.params.id,ownerType,ownerId]
  );
  if(!result.rows[0]) return res.status(404).json({error:'DOCUMENT_NOT_FOUND'});
  const signed=await createDocumentSignedUrl(result.rows[0].storage_path,300);
  res.redirect(302,signed);
}));

app.get('/api/chambers', asyncRoute(async (_req, res) => {
  const result = await pool.query(
    `WITH member_scores AS (
       SELECT cp.chamber_id, COUNT(DISTINCT u.id)::int AS member_count,
              COUNT(sr.id)::int AS member_rating_count, AVG(sr.rating) AS member_average
       FROM consultant_profiles cp
       JOIN users u ON u.id=cp.user_id AND u.status='ACTIVE'
       LEFT JOIN service_reviews sr ON sr.subject_id=u.id
       WHERE cp.membership_status='ACTIVE'
       GROUP BY cp.chamber_id
     ), complaint_scores AS (
       SELECT chamber_id, COUNT(*)::int AS complaint_count,
              COUNT(*) FILTER (WHERE status='RESOLVED')::int AS resolved_count,
              COUNT(*) FILTER (WHERE status IN ('RESOLVED','REJECTED'))::int AS closed_count
       FROM complaints GROUP BY chamber_id
     )
     SELECT c.id,c.name,c.region,c.phone,c.email,c.registry_number,c.registry_verified,c.status,
            c.registry_source,c.registry_checked_at,c.deleted_at,
            COALESCE(ms.member_count,0)::int AS member_count,
            COALESCE(ms.member_rating_count,0)::int AS member_rating_count,
            ROUND(ms.member_average::numeric,2) AS member_average,
            COALESCE(cs.complaint_count,0)::int AS complaint_count,
            COALESCE(cs.resolved_count,0)::int AS resolved_complaints,
            COALESCE(cs.closed_count,0)::int AS closed_complaints,
            CASE WHEN COALESCE(cs.closed_count,0)>0
              THEN ROUND((cs.resolved_count::numeric / cs.closed_count::numeric)*100,1)
              ELSE NULL END AS complaint_resolution_rate,
            CASE
              WHEN COALESCE(ms.member_rating_count,0)>0 AND COALESCE(cs.closed_count,0)>0
                THEN ROUND((0.7*ms.member_average + 0.3*(cs.resolved_count::numeric/cs.closed_count::numeric)*10)::numeric,2)
              WHEN COALESCE(ms.member_rating_count,0)>0 THEN ROUND(ms.member_average::numeric,2)
              WHEN COALESCE(cs.closed_count,0)>0 THEN ROUND((cs.resolved_count::numeric/cs.closed_count::numeric*10)::numeric,2)
              ELSE NULL
            END AS chamber_rating
     FROM chambers c
     LEFT JOIN member_scores ms ON ms.chamber_id=c.id
     LEFT JOIN complaint_scores cs ON cs.chamber_id=c.id
     WHERE c.status <> 'INACTIVE' OR c.deleted_at IS NOT NULL
     ORDER BY CASE WHEN c.deleted_at IS NOT NULL THEN 1 ELSE 0 END,
              chamber_rating DESC NULLS LAST,c.name`
  );
  res.json({ chambers: result.rows });
}));



app.get('/api/chambers/:id/members', requireAuth, requireRole('CLIENT'), asyncRoute(async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) {
    return res.status(400).json({ error: 'INVALID_CHAMBER_ID', message: 'Некорректный идентификатор палаты.' });
  }
  const chamber = await pool.query(
    "SELECT id, name FROM chambers WHERE id=$1 AND status <> 'INACTIVE'",
    [req.params.id]
  );
  if (!chamber.rows[0]) {
    return res.status(404).json({ error: 'CHAMBER_NOT_FOUND', message: 'Палата не найдена или неактивна.' });
  }
  const members = await pool.query(
    `SELECT u.id, u.full_name, u.role, cp.city, cp.region, cp.registration_number,
            cp.experience_years, cp.specialties, cp.verification_status
     FROM consultant_profiles cp
     JOIN users u ON u.id=cp.user_id
     WHERE cp.chamber_id=$1 AND cp.membership_status='ACTIVE'
       AND cp.verification_status='VERIFIED'
       AND u.role IN ('CONSULTANT','ADVOCATE') AND u.status='ACTIVE'
     ORDER BY u.full_name`,
    [req.params.id]
  );
  res.json({ chamber: chamber.rows[0], members: members.rows });
}));

app.get('/api/my/chamber-inquiries', requireAuth, requireRole('CLIENT'), asyncRoute(async (req, res) => {
  const chamberId = typeof req.query.chamberId === 'string' ? req.query.chamberId.trim() : '';
  if (chamberId && !/^[0-9a-f-]{36}$/i.test(chamberId)) {
    return res.status(400).json({ error: 'INVALID_CHAMBER_ID', message: 'Некорректный идентификатор палаты.' });
  }
  const values = [req.user.id];
  const chamberFilter = chamberId ? ' AND i.chamber_id=$2' : '';
  if (chamberId) values.push(chamberId);
  const result = await pool.query(
    `SELECT i.id,i.chamber_id,i.subject,i.message,i.status,i.chamber_response,
            i.created_at,i.responded_at,ch.name AS chamber_name
     FROM chamber_inquiries i
     JOIN chambers ch ON ch.id=i.chamber_id
     WHERE i.client_id=$1${chamberFilter}
     ORDER BY i.created_at DESC
     LIMIT 100`,
    values
  );
  res.json({ inquiries: result.rows });
}));

app.post('/api/chambers/:id/inquiries', requireAuth, requireRole('CLIENT'), asyncRoute(async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) {
    return res.status(400).json({ error: 'INVALID_CHAMBER_ID', message: 'Некорректный идентификатор палаты.' });
  }
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (subject.length < 3 || subject.length > 180 || message.length < 10 || message.length > 5000) {
    return res.status(400).json({
      error: 'INVALID_CHAMBER_INQUIRY',
      message: 'Укажите тему от 3 до 180 символов и текст обращения от 10 до 5000 символов.'
    });
  }
  const chamber = await pool.query(
    "SELECT id, name FROM chambers WHERE id=$1 AND status <> 'INACTIVE'",
    [req.params.id]
  );
  if (!chamber.rows[0]) {
    return res.status(404).json({ error: 'CHAMBER_NOT_FOUND', message: 'Палата не найдена или неактивна.' });
  }
  const created = await pool.query(
    `INSERT INTO chamber_inquiries(chamber_id,client_id,subject,message)
     VALUES($1,$2,$3,$4)
     RETURNING id,chamber_id,client_id,subject,message,status,created_at`,
    [req.params.id, req.user.id, subject, message]
  );
  await pool.query(
    `INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id)
     SELECT u.id,'CHAMBER_INQUIRY','Новое обращение клиента в палату',$2,'CHAMBER_INQUIRY',$3
     FROM users u WHERE u.role='CHAMBER' AND u.chamber_id=$1 AND u.status='ACTIVE'`,
    [req.params.id, 'Поступило новое обращение: ' + subject, created.rows[0].id]
  );
  await audit(req.user.id, 'CHAMBER_INQUIRY_SUBMITTED', 'CHAMBER_INQUIRY', created.rows[0].id, {
    chamberId: req.params.id
  });
  res.status(201).json({
    inquiry: created.rows[0],
    message: 'Обращение успешно направлено в выбранную палату.'
  });
}));

/* Private direct conversation between a chamber and its active member consultant. */
async function chamberConsultantPair(chamberId, consultantId) {
  const result = await pool.query(
    `SELECT cp.chamber_id FROM consultant_profiles cp
     JOIN users u ON u.id=cp.user_id
     WHERE cp.user_id=$1 AND cp.chamber_id=$2 AND cp.membership_status='ACTIVE'
       AND u.role IN ('CONSULTANT','ADVOCATE') AND u.status='ACTIVE'`,
    [consultantId,chamberId]
  );
  return result.rows.length > 0;
}
app.get('/api/chamber/consultants/:id/messages', requireAuth, asyncRoute(async (req,res) => {
  const chamberId=req.user.role==='CHAMBER' ? req.user.chamber_id :
    ['CONSULTANT','ADVOCATE'].includes(req.user.role) ? (await pool.query('SELECT chamber_id FROM consultant_profiles WHERE user_id=$1',[req.user.id])).rows[0]?.chamber_id : null;
  const consultantId=req.params.id;
  const allowed=(req.user.role==='CHAMBER' || (['CONSULTANT','ADVOCATE'].includes(req.user.role) && req.user.id===consultantId)) &&
    await chamberConsultantPair(chamberId,consultantId);
  if(!allowed) return res.status(403).json({error:'CHAMBER_CHAT_FORBIDDEN',message:'Переписка доступна только палате и её действующему члену.'});
  await pool.query(
    `INSERT INTO chamber_consultant_message_reads(message_id,user_id)
     SELECT m.id,$3 FROM chamber_consultant_messages m
     WHERE m.chamber_id=$1 AND m.consultant_id=$2 AND m.sender_id<>$3
     ON CONFLICT(message_id,user_id) DO NOTHING`,
    [chamberId,consultantId,req.user.id]
  );
  const result=await pool.query(
    `SELECT m.id,m.sender_id,m.body,m.created_at,u.full_name AS sender_name,u.role AS sender_role
     FROM chamber_consultant_messages m JOIN users u ON u.id=m.sender_id
     WHERE m.chamber_id=$1 AND m.consultant_id=$2 ORDER BY m.created_at ASC LIMIT 500`,
    [chamberId,consultantId]
  );
  res.json({messages:result.rows});
}));
app.post('/api/chamber/consultants/:id/messages', requireAuth, asyncRoute(async (req,res) => {
  const body=typeof req.body?.body==='string'?req.body.body.trim():'';
  if(!body || body.length>5000) return res.status(400).json({error:'INVALID_MESSAGE',message:'Сообщение должно содержать от 1 до 5000 символов.'});
  const consultantId=req.params.id;
  const chamberId=req.user.role==='CHAMBER' ? req.user.chamber_id :
    ['CONSULTANT','ADVOCATE'].includes(req.user.role) ? (await pool.query('SELECT chamber_id FROM consultant_profiles WHERE user_id=$1',[req.user.id])).rows[0]?.chamber_id : null;
  const allowed=(req.user.role==='CHAMBER' || (['CONSULTANT','ADVOCATE'].includes(req.user.role) && req.user.id===consultantId)) &&
    await chamberConsultantPair(chamberId,consultantId);
  if(!allowed) return res.status(403).json({error:'CHAMBER_CHAT_FORBIDDEN',message:'Нет доступа к этой переписке.'});
  const saved=await pool.query(
    'INSERT INTO chamber_consultant_messages(chamber_id,consultant_id,sender_id,body) VALUES($1,$2,$3,$4) RETURNING id,sender_id,body,created_at',
    [chamberId,consultantId,req.user.id,body]
  );
  const recipientIds=req.user.role==='CHAMBER'
    ? [consultantId]
    : (await pool.query("SELECT id FROM users WHERE role='CHAMBER' AND chamber_id=$1 AND status='ACTIVE'",[chamberId])).rows.map(x=>x.id);
  for(const recipient of recipientIds) await pool.query(
    "INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id) VALUES($1,'CHAMBER_DIRECT_MESSAGE',$2,$3,'CONSULTANT',$4)",
    [recipient,req.user.role==='CHAMBER'?'Сообщение от палаты':'Сообщение от юриста',body.slice(0,180),consultantId]
  );
  res.status(201).json({message:saved.rows[0]});
}));

/* One announcement is stored once and delivered to every active member. */
app.get('/api/chamber/announcements', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req,res) => {
  if(!req.user.chamber_id) return res.status(403).json({error:'CHAMBER_NOT_LINKED'});
  const result=await pool.query(
    'SELECT id,title,body,created_at FROM chamber_announcements WHERE chamber_id=$1 ORDER BY created_at DESC LIMIT 100',
    [req.user.chamber_id]
  );
  res.json({announcements:result.rows});
}));
app.get('/api/consultant/chamber-announcements', requireAuth, requireRole('CONSULTANT','ADVOCATE'), asyncRoute(async (req,res) => {
  const result=await pool.query(
    `SELECT a.id,a.title,a.body,a.created_at,c.name AS chamber_name
     FROM chamber_announcements a JOIN consultant_profiles cp ON cp.chamber_id=a.chamber_id
     JOIN chambers c ON c.id=a.chamber_id
     WHERE cp.user_id=$1 AND cp.membership_status='ACTIVE'
     ORDER BY a.created_at DESC LIMIT 100`,
    [req.user.id]
  );
  res.json({announcements:result.rows});
}));
app.post('/api/chamber/announcements', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req,res) => {
  if(!req.user.chamber_id) return res.status(403).json({error:'CHAMBER_NOT_LINKED'});
  const title=typeof req.body?.title==='string'?req.body.title.trim():'';
  const body=typeof req.body?.body==='string'?req.body.body.trim():'';
  if(title.length<3 || title.length>160 || body.length<5 || body.length>5000)
    return res.status(400).json({error:'INVALID_ANNOUNCEMENT',message:'Заголовок: 3–160 символов, текст: 5–5000 символов.'});
  const saved=await pool.query(
    'INSERT INTO chamber_announcements(chamber_id,author_id,title,body) VALUES($1,$2,$3,$4) RETURNING id,title,body,created_at',
    [req.user.chamber_id,req.user.id,title,body]
  );
  const members=await pool.query(
    `SELECT u.id FROM users u JOIN consultant_profiles cp ON cp.user_id=u.id
     WHERE cp.chamber_id=$1 AND cp.membership_status='ACTIVE' AND u.role IN ('CONSULTANT','ADVOCATE') AND u.status='ACTIVE'`,
    [req.user.chamber_id]
  );
  for(const member of members.rows) await pool.query(
    "INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id) VALUES($1,'CHAMBER_ANNOUNCEMENT',$2,$3,'CHAMBER_ANNOUNCEMENT',$4)",
    [member.id,title,body.slice(0,180),saved.rows[0].id]
  );
  await audit(req.user.id,'CHAMBER_ANNOUNCEMENT_PUBLISHED','CHAMBER_ANNOUNCEMENT',saved.rows[0].id,{recipients:members.rows.length});
  res.status(201).json({announcement:saved.rows[0],recipients:members.rows.length,message:'Объявление опубликовано и направлено всем действующим членам палаты.'});
}));

app.post('/api/consultants/me/chamber-request', requireAuth, requireRole('CONSULTANT','ADVOCATE'), asyncRoute(async (req, res) => {
  const chamberId = req.body?.chamberId;
  if (typeof chamberId !== 'string' || !/^[0-9a-f-]{36}$/i.test(chamberId)) {
    return res.status(400).json({ error: 'INVALID_CHAMBER', message: 'Выберите палату.' });
  }
  const profile = await pool.query(
    'SELECT chamber_id, membership_status FROM consultant_profiles WHERE user_id = $1',
    [req.user.id]
  );
  if (!profile.rows[0]) return res.status(404).json({ error: 'PROFILE_NOT_FOUND' });
  if (profile.rows[0].membership_status === 'ACTIVE') {
    return res.status(409).json({ error: 'ALREADY_MEMBER', message: 'У вас уже подтверждено членство в палате.' });
  }
  const chamber = await pool.query("SELECT id, name, status, registry_verified FROM chambers WHERE id = $1 AND status <> 'INACTIVE'", [chamberId]);
  if (!chamber.rows[0]) return res.status(404).json({ error: 'CHAMBER_NOT_FOUND', message: 'Палата не найдена или неактивна.' });
  const result = await inTransaction(async (client) => {
    const membership = await client.query(
      `INSERT INTO chamber_memberships(chamber_id, consultant_id, initiated_by, status)
       VALUES($1,$2,$2,'REQUESTED')
       ON CONFLICT(chamber_id, consultant_id) DO UPDATE SET
         initiated_by = EXCLUDED.initiated_by, status = 'REQUESTED',
         message = NULL, decision_note = NULL, decided_by = NULL, updated_at = NOW()
       WHERE chamber_memberships.status IN ('REJECTED','REQUESTED','LEFT')
       RETURNING id, chamber_id, consultant_id, status, created_at`,
      [chamberId, req.user.id]
    );
    if (!membership.rows[0]) throw Object.assign(new Error('Для этой палаты уже существует приглашение или подтверждённое членство.'), { statusCode: 409 });
    await client.query(
      "UPDATE consultant_profiles SET membership_status = 'REQUESTED', updated_at = NOW() WHERE user_id = $1",
      [req.user.id]
    );
    return membership.rows[0];
  });
  await audit(req.user.id, 'CHAMBER_MEMBERSHIP_REQUESTED', 'CHAMBER_MEMBERSHIP', result.id, { chamberId });
  res.status(201).json({ membership: result, chamber: chamber.rows[0], message: 'Заявка на вступление направлена в палату.' });
}));

app.get('/api/consultants/me/chamber-membership', requireAuth, requireRole('CONSULTANT','ADVOCATE'), asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT m.id, m.status, m.message, m.decision_note, m.created_at, m.updated_at,
            c.id AS chamber_id, c.name AS chamber_name, c.region, c.registry_verified,
            c.registry_number
     FROM chamber_memberships m JOIN chambers c ON c.id = m.chamber_id
     WHERE m.consultant_id = $1 ORDER BY m.updated_at DESC LIMIT 20`,
    [req.user.id]
  );
  res.json({ memberships: result.rows });
}));
app.post('/api/consultants/me/chamber-membership/leave', requireAuth, requireRole('CONSULTANT','ADVOCATE'), asyncRoute(async (req, res) => {
  const result = await inTransaction(async (client) => {
    const profile = await client.query(
      'SELECT chamber_id, membership_status FROM consultant_profiles WHERE user_id = $1 FOR UPDATE',
      [req.user.id]
    );
    const current = profile.rows[0];
    if (!current || current.membership_status !== 'ACTIVE' || !current.chamber_id) return null;
    const membership = await client.query(
      "SELECT id, chamber_id FROM chamber_memberships WHERE consultant_id = $1 AND chamber_id = $2 AND status = 'ACTIVE' FOR UPDATE",
      [req.user.id, current.chamber_id]
    );
    if (!membership.rows[0]) return null;
    await client.query(
      "UPDATE chamber_memberships SET status = 'LEFT', decision_note = 'Членство прекращено по инициативе специалиста', updated_at = NOW() WHERE id = $1",
      [membership.rows[0].id]
    );
    await client.query(
      "UPDATE chamber_memberships SET status = 'REJECTED', decision_note = 'Заявка или приглашение закрыты после выхода из палаты', updated_at = NOW() WHERE consultant_id = $1 AND status IN ('REQUESTED','INVITED')",
      [req.user.id]
    );
    await client.query(
      "UPDATE consultant_profiles SET chamber_id = NULL, membership_status = 'NONE', membership_accepted_at = NULL, updated_at = NOW() WHERE user_id = $1",
      [req.user.id]
    );
    return { membershipId: membership.rows[0].id, chamberId: current.chamber_id };
  });
  if (!result) return res.status(409).json({ error: 'ACTIVE_MEMBERSHIP_NOT_FOUND', message: 'У вас нет действующего членства, из которого можно выйти.' });
  await audit(req.user.id, 'CHAMBER_MEMBERSHIP_LEFT', 'CHAMBER_MEMBERSHIP', result.membershipId, { chamberId: result.chamberId });
  await pool.query(
    "INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id) SELECT created_by,'CHAMBER_MEMBERSHIP_LEFT','Выход из палаты','Юрист или адвокат прекратил членство в вашей палате.','CHAMBER_MEMBERSHIP',$1 FROM chambers WHERE id = $2 AND created_by IS NOT NULL",
    [result.membershipId, result.chamberId]
  );
  res.json({ message: 'Вы вышли из палаты. Теперь можно выбрать другую палату и подать новую заявку.' });
}));



app.put('/api/chamber/memberships/:id/dues', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req,res) => {
  if (!req.user.chamber_id) return res.status(403).json({error:'CHAMBER_NOT_LINKED'});
  const amount = req.body?.amount === undefined || req.body?.amount === null || req.body?.amount === '' ? null : Number(req.body?.amount);
  const dueDate = typeof req.body?.nextDueDate === 'string' ? req.body.nextDueDate : null;
  if (amount !== null && (!Number.isFinite(amount) || amount < 0 || amount > 1000000000))
    return res.status(400).json({error:'INVALID_DUES_AMOUNT',message:'Укажите корректную сумму взноса.'});
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate))
    return res.status(400).json({error:'INVALID_DUE_DATE',message:'Укажите дату в формате ГГГГ-ММ-ДД.'});
  const updated = await pool.query(
    `UPDATE chamber_memberships SET dues_amount=$3,next_due_date=$4::date,dues_note=NULLIF($5,''),updated_at=NOW()
     WHERE id=$1 AND chamber_id=$2 AND status='ACTIVE'
     RETURNING id,consultant_id,dues_amount,next_due_date,last_paid_at`,
    [req.params.id,req.user.chamber_id,amount,dueDate,typeof req.body?.note==='string'?req.body.note.trim().slice(0,500):'']
  );
  if (!updated.rows[0]) return res.status(404).json({error:'ACTIVE_MEMBERSHIP_NOT_FOUND'});
  await pool.query(
    `INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id)
     VALUES($1,'MEMBERSHIP_DUES_SCHEDULED','Установлен срок членского взноса',$2,'CHAMBER_MEMBERSHIP',$3)`,
    [updated.rows[0].consultant_id, dueDate ? `Следующая дата оплаты членского взноса: ${dueDate}.` : 'Палата обновила условия оплаты членского взноса.', updated.rows[0].id]
  );
  await audit(req.user.id,'MEMBERSHIP_DUES_SCHEDULED','CHAMBER_MEMBERSHIP',updated.rows[0].id,{amount,nextDueDate:dueDate});
  res.json({membership:updated.rows[0],message:'График членского взноса сохранён.'});
}));

app.post('/api/consultants/me/membership-dues/paid', requireAuth, requireRole('CONSULTANT','ADVOCATE'), asyncRoute(async (req,res) => {
  const membership = await pool.query(
    `SELECT id,chamber_id FROM chamber_memberships
     WHERE consultant_id=$1 AND status='ACTIVE' ORDER BY accepted_at DESC NULLS LAST LIMIT 1`,[req.user.id]);
  const row=membership.rows[0];
  if(!row) return res.status(404).json({error:'ACTIVE_MEMBERSHIP_NOT_FOUND'});
  await pool.query(
    `INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id)
     SELECT u.id,'MEMBERSHIP_DUES_PAYMENT_REPORTED','Юрист сообщил об оплате взноса',
       'Юрист сообщил об оплате членского взноса. Проверьте поступление платежа.',
       'CHAMBER_MEMBERSHIP',$2 FROM users u
     WHERE u.chamber_id=$1 AND u.role='CHAMBER' AND u.status='ACTIVE'`,
    [row.chamber_id,row.id]);
  await audit(req.user.id,'MEMBERSHIP_DUES_PAYMENT_REPORTED','CHAMBER_MEMBERSHIP',row.id);
  res.json({message:'Сообщение об оплате направлено в палату. Факт оплаты подтверждает палата.'});
}));

async function createMembershipDueReminders(consultantId) {
  const due=await pool.query(
    `SELECT id,next_due_date FROM chamber_memberships
     WHERE consultant_id=$1 AND status='ACTIVE' AND next_due_date IS NOT NULL
     ORDER BY accepted_at DESC NULLS LAST LIMIT 1`,[consultantId]);
  const row=due.rows[0]; if(!row) return;
  const stages=[
    {days:7,suffix:'7',title:'Скоро срок оплаты членского взноса',body:'До даты оплаты членского взноса осталось 7 дней.'},
    {days:3,suffix:'3',title:'Напоминание об оплате членского взноса',body:'До даты оплаты членского взноса осталось 3 дня.'},
    {days:1,suffix:'1',title:'Завтра срок оплаты членского взноса',body:'Пожалуйста, не забудьте оплатить членский взнос завтра.'},
    {days:0,suffix:'0',title:'Сегодня срок оплаты членского взноса',body:'Сегодня наступил установленный палатой срок оплаты членского взноса.'},
    {days:-1,suffix:'L',title:'Просрочен членский взнос',body:'Срок оплаты членского взноса истёк. Свяжитесь с палатой.'}
  ];
  const dateKey=String(row.next_due_date).replaceAll('-','');
  for(const stage of stages) {
    const type='MEM_DUE_'+stage.suffix+'_'+dateKey;
    await pool.query(
      `INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id)
       SELECT $1,$2,$3,$4,'CHAMBER_MEMBERSHIP',$5
       WHERE CURRENT_DATE >= $6::date - ($7::int * INTERVAL '1 day')
         AND NOT EXISTS (SELECT 1 FROM app_notifications n WHERE n.user_id=$1 AND n.type=$2 AND n.entity_id=$5)`,
      [consultantId,type,stage.title,stage.body,row.id,row.next_due_date,stage.days]);
  }
}

app.get('/api/consultants/me/membership-dues', requireAuth, requireRole('CONSULTANT','ADVOCATE'), asyncRoute(async (req,res) => {
  await createMembershipDueReminders(req.user.id);
  const result=await pool.query(
    `SELECT m.id,m.dues_amount,m.next_due_date,m.last_paid_at,m.dues_note,m.accepted_at,c.name AS chamber_name,
       CASE WHEN m.next_due_date<CURRENT_DATE THEN 'OVERDUE'
            WHEN m.next_due_date<=CURRENT_DATE+7 THEN 'DUE_SOON' ELSE 'SCHEDULED' END AS payment_status
     FROM chamber_memberships m JOIN chambers c ON c.id=m.chamber_id
     WHERE m.consultant_id=$1 AND m.status='ACTIVE'
     ORDER BY m.accepted_at DESC NULLS LAST LIMIT 1`,[req.user.id]);
  res.json({dues:result.rows[0]||null});
}));

app.get('/api/chamber/consultants/:consultantId/performance', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req,res) => {
  if(!req.user.chamber_id) return res.status(403).json({error:'CHAMBER_NOT_LINKED'});
  const months=Number(req.query.months||1);
  if(![1,3,6,12].includes(months)) return res.status(400).json({error:'INVALID_PERIOD',message:'Допустимые периоды: 1, 3, 6 или 12 месяцев.'});
  const member=await pool.query(
    `SELECT 1 FROM chamber_memberships WHERE chamber_id=$1 AND consultant_id=$2 AND status='ACTIVE'`,
    [req.user.chamber_id,req.params.consultantId]);
  if(!member.rows[0]) return res.status(404).json({error:'CHAMBER_MEMBER_NOT_FOUND'});
  const result=await pool.query(
    `SELECT COUNT(DISTINCT sa.id)::int AS total_services,
       COUNT(DISTINCT sa.id) FILTER (WHERE sc.status='CONFIRMED' OR sa.status='COMPLETED')::int AS completed_services,
       COUNT(DISTINCT sa.id) FILTER (WHERE sa.status IN ('ACTIVE','COMPLETION_PENDING'))::int AS in_progress_services,
       COUNT(DISTINCT sa.id) FILTER (WHERE sa.deadline_at<NOW() AND sa.status NOT IN ('COMPLETED','CANCELLED'))::int AS overdue_services,
       COUNT(DISTINCT sa.id) FILTER (WHERE sa.status='CANCELLED')::int AS cancelled_services,
       COUNT(DISTINCT sa.id) FILTER (WHERE sa.status='DISPUTED' OR sc.status='DISPUTED')::int AS disputed_services
     FROM service_agreements sa LEFT JOIN service_completions sc ON sc.agreement_id=sa.id
     WHERE sa.consultant_id=$1 AND sa.created_at>=NOW()-($2::int*INTERVAL '1 month')`,
    [req.params.consultantId,months]);
  const row=result.rows[0], completed=Number(row.completed_services||0), total=Number(row.total_services||0);
  res.json({periodMonths:months,report:{...row,completion_rate:total?Math.round(completed/total*1000)/10:0,
    non_completed_services:total-completed}});
}));
app.get('/api/chamber/memberships', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req, res) => {
  if (!req.user.chamber_id) return res.status(403).json({ error: 'CHAMBER_NOT_LINKED' });
  const result = await pool.query(
    `SELECT m.id, m.status, m.message, m.created_at, m.updated_at,
            u.id AS consultant_id, u.full_name, u.phone,
            cp.registration_number, cp.region, cp.experience_years, cp.specialties,
            cp.office_address, cp.service_id_number, cp.public_status, cp.membership_accepted_at,
            cp.verification_status, cp.membership_status
     FROM chamber_memberships m
     JOIN users u ON u.id = m.consultant_id
     LEFT JOIN consultant_profiles cp ON cp.user_id = u.id
     WHERE m.chamber_id = $1 ORDER BY
       CASE m.status WHEN 'REQUESTED' THEN 0 WHEN 'INVITED' THEN 1 WHEN 'ACTIVE' THEN 2 ELSE 3 END,
       m.created_at DESC`,
    [req.user.chamber_id]
  );
  res.json({ memberships: result.rows });
}));

/* Consultant verification is handled by the chamber selected by the consultant. */
app.get('/api/chamber/consultants/verification', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req, res) => {
  if (!req.user.chamber_id) return res.status(403).json({ error: 'CHAMBER_NOT_LINKED' });
  const result = await pool.query(
    `SELECT u.id, u.full_name, u.phone, cp.registration_number, cp.region,
            cp.experience_years, cp.specialties, cp.bio, cp.office_address,
            cp.service_id_number, cp.verification_status, cp.verification_note,
            cp.membership_status, cp.membership_accepted_at
     FROM consultant_profiles cp
     JOIN users u ON u.id = cp.user_id
     WHERE cp.chamber_id = $1 AND u.role IN ('CONSULTANT','ADVOCATE') AND u.status = 'ACTIVE'
       AND cp.verification_status = 'PENDING'
     ORDER BY u.created_at ASC LIMIT 500`,
    [req.user.chamber_id]
  );
  res.json({ consultants: result.rows });
}));

app.patch('/api/chamber/consultants/:id/verification', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req, res) => {
  if (!req.user.chamber_id) return res.status(403).json({ error: 'CHAMBER_NOT_LINKED' });
  const status = req.body?.status;
  if (!['VERIFIED', 'REJECTED', 'PENDING'].includes(status)) {
    return res.status(400).json({ error: 'INVALID_STATUS', message: 'Выберите подтверждение, отказ или возврат на доработку.' });
  }
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 2000) : '';
  if (status === 'REJECTED' && note.length < 5) {
    return res.status(400).json({ error: 'REJECTION_NOTE_REQUIRED', message: 'При отказе укажите причину не менее чем в 5 символов.' });
  }
  const result = await pool.query(
    `UPDATE consultant_profiles
     SET verification_status = $3::varchar(20), verification_note = NULLIF($4::text, ''),
         verified_at = CASE WHEN $3::varchar(20) = 'VERIFIED'::varchar THEN NOW() ELSE NULL END,
         updated_at = NOW()
     WHERE user_id = $1 AND chamber_id = $2
     RETURNING user_id, verification_status, verification_note, verified_at`,
    [req.params.id, req.user.chamber_id, status, note]
  );
  if (!result.rows[0]) return res.status(404).json({ error: 'CONSULTANT_NOT_IN_CHAMBER', message: 'Этот консультант не зарегистрирован в вашей палате.' });
  const message = status === 'VERIFIED'
    ? 'Палата подтвердила ваш профессиональный профиль.'
    : status === 'REJECTED'
      ? 'Палата отклонила проверку профиля. Ознакомьтесь с причиной в профиле.'
      : 'Палата вернула профиль на доработку.';
  await pool.query(
    `INSERT INTO app_notifications(user_id, type, title, body, entity_type, entity_id)
     VALUES($1, 'CONSULTANT_VERIFICATION_UPDATED', 'Решение палаты по профилю', $2, 'CONSULTANT', $1)`,
    [req.params.id, message + (note ? ' Комментарий: ' + note : '')]
  );
  await audit(req.user.id, 'CONSULTANT_VERIFICATION_CHANGED_BY_CHAMBER', 'CONSULTANT', req.params.id, { status });
  res.json({ profile: result.rows[0], message: status === 'VERIFIED' ? 'Профиль консультанта подтверждён палатой.' : status === 'REJECTED' ? 'Профиль отклонён. Причина направлена консультанту.' : 'Профиль возвращён на доработку.' });
}));


app.get('/api/chamber/consultants', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req, res) => {
  if (!req.user.chamber_id) return res.status(403).json({ error: 'CHAMBER_NOT_LINKED' });
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (query.length < 2) return res.json({ consultants: [] });
  const result = await pool.query(
    `SELECT u.id, u.full_name, u.phone, cp.region, cp.registration_number,
            cp.experience_years, cp.specialties, cp.membership_status
     FROM users u JOIN consultant_profiles cp ON cp.user_id = u.id
     WHERE u.role IN ('CONSULTANT','ADVOCATE') AND u.status = 'ACTIVE'
       AND (u.full_name ILIKE $1 OR u.phone ILIKE $1)
       AND cp.membership_status <> 'ACTIVE'
       AND NOT EXISTS (
         SELECT 1 FROM chamber_memberships m
         WHERE m.chamber_id = $2 AND m.consultant_id = u.id
           AND m.status IN ('REQUESTED','INVITED','ACTIVE')
       )
     ORDER BY u.full_name LIMIT 30`,
    [`%${query}%`, req.user.chamber_id]
  );
  res.json({ consultants: result.rows });
}));

app.post('/api/chamber/memberships/invite', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req, res) => {
  if (!req.user.chamber_id) return res.status(403).json({ error: 'CHAMBER_NOT_LINKED' });
  const consultantId = req.body?.consultantId;
  if (typeof consultantId !== 'string' || !/^[0-9a-f-]{36}$/i.test(consultantId)) {
    return res.status(400).json({ error: 'INVALID_CONSULTANT', message: 'Выберите консультанта.' });
  }
  const consultant = await pool.query(
    "SELECT u.id FROM users u JOIN consultant_profiles cp ON cp.user_id = u.id WHERE u.id = $1 AND u.role IN ('CONSULTANT','ADVOCATE') AND u.status = 'ACTIVE' AND cp.membership_status <> 'ACTIVE'",
    [consultantId]
  );
  if (!consultant.rows[0]) return res.status(404).json({ error: 'CONSULTANT_NOT_FOUND' });
  const result = await pool.query(
    `INSERT INTO chamber_memberships(chamber_id, consultant_id, initiated_by, status)
     VALUES($1,$2,$3,'INVITED')
     ON CONFLICT(chamber_id, consultant_id) DO UPDATE SET
       initiated_by = EXCLUDED.initiated_by, status = 'INVITED',
       message = NULL, decision_note = NULL, decided_by = NULL, updated_at = NOW()
     WHERE chamber_memberships.status IN ('REJECTED')
     RETURNING id, status, consultant_id`,
    [req.user.chamber_id, consultantId, req.user.id]
  );
  if (!result.rows[0]) return res.status(409).json({ error: 'MEMBERSHIP_EXISTS', message: 'По этому консультанту уже есть заявка или приглашение.' });
  await pool.query("UPDATE consultant_profiles SET membership_status = 'INVITED', updated_at = NOW() WHERE user_id = $1", [consultantId]);
  await audit(req.user.id, 'CHAMBER_MEMBERSHIP_INVITED', 'CHAMBER_MEMBERSHIP', result.rows[0].id, { consultantId });
  res.status(201).json({ membership: result.rows[0], message: 'Приглашение отправлено консультанту.' });
}));

app.patch('/api/chamber/memberships/:id', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req, res) => {
  if (!req.user.chamber_id) return res.status(403).json({ error: 'CHAMBER_NOT_LINKED' });
  const decision = req.body?.decision;
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1000) : '';
  if (!['ACCEPT','REJECT'].includes(decision)) return res.status(400).json({ error: 'INVALID_DECISION' });
  const result = await inTransaction(async (client) => {
    const found = await client.query(
      'SELECT id, consultant_id, status FROM chamber_memberships WHERE id = $1 AND chamber_id = $2 FOR UPDATE',
      [req.params.id, req.user.chamber_id]
    );
    const row = found.rows[0];
    if (!row || !['REQUESTED','INVITED'].includes(row.status)) return null;
    if (decision === 'ACCEPT') {
      const current = await client.query(
        "SELECT chamber_id FROM consultant_profiles WHERE user_id = $1 AND membership_status = 'ACTIVE' AND chamber_id IS DISTINCT FROM $2 FOR UPDATE",
        [row.consultant_id, req.user.chamber_id]
      );
      if (current.rows[0]) return { error: 'ALREADY_MEMBER' };
    }
    const next = decision === 'ACCEPT' ? 'ACTIVE' : 'REJECTED';
    await client.query(
      'UPDATE chamber_memberships SET status = $2::varchar, accepted_at = CASE WHEN $2::varchar = \'ACTIVE\' THEN COALESCE(accepted_at,NOW()) ELSE accepted_at END, decision_note = NULLIF($3, \'\'), decided_by = $4, updated_at = NOW() WHERE id = $1',
      [row.id, next, note, req.user.id]
    );
    if (decision === 'ACCEPT') {
      await client.query(
        "UPDATE chamber_memberships SET status = 'REJECTED', decision_note = 'Consultant joined another chamber', decided_by = $3, updated_at = NOW() WHERE consultant_id = $1 AND chamber_id <> $2 AND status IN ('REQUESTED','INVITED')",
        [row.consultant_id, req.user.chamber_id, req.user.id]
      );
      await client.query(
        "UPDATE consultant_profiles SET chamber_id = $2, membership_status = 'ACTIVE', membership_accepted_at = COALESCE(membership_accepted_at,NOW()), updated_at = NOW() WHERE user_id = $1",
        [row.consultant_id, req.user.chamber_id]
      );
    } else {
      await client.query(
        "UPDATE consultant_profiles SET membership_status = CASE WHEN chamber_id IS NULL THEN 'REJECTED' ELSE 'ACTIVE' END, updated_at = NOW() WHERE user_id = $1 AND chamber_id IS DISTINCT FROM $2",
        [row.consultant_id, req.user.chamber_id]
      );
    }
    return { id: row.id, consultantId: row.consultant_id, status: next };
  });
  if (result?.error === 'ALREADY_MEMBER') return res.status(409).json({ error: 'ALREADY_MEMBER', message: 'Консультант уже состоит в другой палате.' });
  if (!result) return res.status(404).json({ error: 'MEMBERSHIP_NOT_FOUND', message: 'Ожидающая заявка или приглашение не найдены.' });
  await audit(req.user.id, 'CHAMBER_MEMBERSHIP_DECIDED', 'CHAMBER_MEMBERSHIP', result.id, { status: result.status });
  res.json({ membership: result, message: result.status === 'ACTIVE' ? 'Членство подтверждено палатой.' : 'Заявка отклонена.' });
}));

app.patch('/api/consultants/me/chamber-invitations/:id', requireAuth, requireRole('CONSULTANT','ADVOCATE'), asyncRoute(async (req, res) => {
  const accept = req.body?.accept;
  if (typeof accept !== 'boolean') return res.status(400).json({ error: 'INVALID_DECISION' });
  const result = await inTransaction(async (client) => {
    const found = await client.query(
      "SELECT id, chamber_id, status FROM chamber_memberships WHERE id = $1 AND consultant_id = $2 AND status = 'INVITED' FOR UPDATE",
      [req.params.id, req.user.id]
    );
    const row = found.rows[0];
    if (!row) return null;
    if (accept) {
      const current = await client.query(
        "SELECT chamber_id FROM consultant_profiles WHERE user_id = $1 AND membership_status = 'ACTIVE' AND chamber_id IS DISTINCT FROM $2",
        [req.user.id, row.chamber_id]
      );
      if (current.rows[0]) return { error: 'ALREADY_MEMBER' };
    }
    const next = accept ? 'ACTIVE' : 'REJECTED';
    await client.query(
      'UPDATE chamber_memberships SET status = $2, accepted_at = CASE WHEN $2 = \'ACTIVE\' THEN COALESCE(accepted_at,NOW()) ELSE accepted_at END, decided_by = $3, updated_at = NOW() WHERE id = $1',
      [row.id, next, req.user.id]
    );
    if (accept) {
      await client.query(
        "UPDATE chamber_memberships SET status = 'REJECTED', decision_note = 'Consultant joined another chamber', decided_by = $2, updated_at = NOW() WHERE consultant_id = $1 AND chamber_id <> $3 AND status IN ('REQUESTED','INVITED')",
        [req.user.id, req.user.id, row.chamber_id]
      );
      await client.query(
        "UPDATE consultant_profiles SET chamber_id = $2, membership_status = 'ACTIVE', membership_accepted_at = COALESCE(membership_accepted_at,NOW()), updated_at = NOW() WHERE user_id = $1",
        [req.user.id, row.chamber_id]
      );
    } else {
      await client.query(
        "UPDATE consultant_profiles SET membership_status = CASE WHEN chamber_id IS NULL THEN 'REJECTED' ELSE 'ACTIVE' END, updated_at = NOW() WHERE user_id = $1 AND chamber_id IS DISTINCT FROM $2",
        [req.user.id, row.chamber_id]
      );
    }
    return { id: row.id, status: next, chamberId: row.chamber_id };
  });
  if (result?.error === 'ALREADY_MEMBER') return res.status(409).json({ error: 'ALREADY_MEMBER', message: 'У вас уже подтверждено членство в другой палате.' });
  if (!result) return res.status(404).json({ error: 'INVITATION_NOT_FOUND' });
  await audit(req.user.id, 'CONSULTANT_CHAMBER_INVITATION_DECIDED', 'CHAMBER_MEMBERSHIP', result.id, { status: result.status });
  res.json({ membership: result, message: result.status === 'ACTIVE' ? 'Приглашение принято. Членство подтверждено.' : 'Приглашение отклонено.' });
}));

app.post('/api/consultants/:id/orders', requireAuth, requireRole('CLIENT'), asyncRoute(async (req, res) => {
  const data = requestSchema.parse(req.body);
  const created = await inTransaction(async (client) => {
    const professionalResult = await client.query(
      `SELECT u.id, u.full_name, u.role, cp.verification_status, cp.public_status
       FROM users u
       JOIN consultant_profiles cp ON cp.user_id = u.id
       WHERE u.id = $1 AND u.status = 'ACTIVE' AND u.role IN ('CONSULTANT','ADVOCATE')
       FOR UPDATE OF u, cp`,
      [req.params.id]
    );
    const professional = professionalResult.rows[0];
    if (!professional) return { error: 'PROFESSIONAL_NOT_FOUND' };
    if (professional.verification_status !== 'VERIFIED') return { error: 'PROFESSIONAL_NOT_VERIFIED' };
    if ((professional.public_status || 'AVAILABLE') !== 'AVAILABLE') return { error: 'PROFESSIONAL_UNAVAILABLE' };

    const inserted = await client.query(
      `INSERT INTO service_requests
         (client_id, title, description, category, budget_min, budget_max, region,
          service_format, status, assigned_consultant_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,'ASSIGNED',$9)
       RETURNING *`,
      [req.user.id, data.title, data.description, data.category, data.budgetMin ?? null,
        data.budgetMax ?? null, data.region ?? null, data.serviceFormat, professional.id]
    );
    const order = inserted.rows[0];
    await client.query(
      `INSERT INTO service_case_events(request_id,actor_id,event_type,title,details)
       VALUES($1,$2,'CREATED','Клиент выбрал специалиста напрямую',
         'Заказ создан из каталога. Исполнитель выбран клиентом без публикации общей заявки.')`,
      [order.id, req.user.id]
    );
    await client.query(
      `INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id)
       VALUES($1,'DIRECT_SERVICE_ORDER','Новый прямой заказ от клиента',$2,'SERVICE_REQUEST',$3)`,
      [professional.id, data.title.slice(0, 180), order.id]
    );
    return { order, professionalName: professional.full_name };
  });

  if (created.error) {
    const details = {
      PROFESSIONAL_NOT_FOUND: { status: 404, message: 'Выбранный специалист не найден или его профиль неактивен.' },
      PROFESSIONAL_NOT_VERIFIED: { status: 409, message: 'Профиль специалиста ещё не подтверждён палатой. Выберите подтверждённого специалиста.' },
      PROFESSIONAL_UNAVAILABLE: { status: 409, message: 'Специалист временно не принимает новые заказы.' }
    };
    const failure = details[created.error];
    return res.status(failure.status).json({ error: created.error, message: failure.message });
  }

  await audit(req.user.id, 'DIRECT_SERVICE_ORDER_CREATED', 'SERVICE_REQUEST', created.order.id, {
    consultantId: req.params.id
  });
  res.status(201).json({
    request: created.order,
    message: 'Заказ направлен выбранному специалисту и закреплён за ним. Общая заявка не публиковалась.',
    professionalName: created.professionalName
  });
}));

app.post('/api/requests', requireAuth, requireRole('CLIENT'), asyncRoute(async (req, res) => {
  const data = requestSchema.parse(req.body);
  const result = await pool.query(
    `INSERT INTO service_requests
       (client_id, title, description, category, budget_min, budget_max, region, service_format)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8)
     RETURNING *`,
    [req.user.id, data.title, data.description, data.category, data.budgetMin ?? null,
      data.budgetMax ?? null, data.region ?? null, data.serviceFormat]
  );
  await pool.query(
    `INSERT INTO service_case_events(request_id,actor_id,event_type,title,details)
     VALUES($1,$2,'CREATED','Заявка создана','Клиент разместил заявку в приложении.')`,
    [result.rows[0].id,req.user.id]
  );
  await audit(req.user.id, 'REQUEST_CREATED', 'SERVICE_REQUEST', result.rows[0].id);
  res.status(201).json({ request: result.rows[0] });
}));

app.get('/api/requests', requireAuth, asyncRoute(async (req, res) => {
  if (req.user.role === 'CLIENT') {
    const result = await pool.query(
      `SELECT r.*, (SELECT COUNT(*) FROM proposals p WHERE p.request_id = r.id) AS proposals_count,
         (SELECT COUNT(*) FROM service_messages m
            WHERE m.request_id=r.id AND m.sender_id <> $1
              AND NOT EXISTS (SELECT 1 FROM service_message_reads mr WHERE mr.message_id=m.id AND mr.user_id=$1)
         )::int AS unread_messages_count,
         sa.id AS agreement_id, sa.status AS agreement_status, sa.deadline_at AS agreement_deadline_at,
         sa.amount AS agreement_amount, sa.payment_timing AS agreement_payment_timing,
         latest_payment.id AS payment_id, latest_payment.status AS payment_status,
         ext.id AS pending_extension_id, ext.proposed_deadline AS proposed_deadline, ext.reason AS extension_reason, ext.requested_by AS extension_requested_by,
         sc.id AS completion_id, sc.status AS completion_status,
         professional.full_name AS assigned_consultant_name,
         professional.deleted_at AS assigned_consultant_deleted_at
       FROM service_requests r
       LEFT JOIN service_agreements sa ON sa.request_id=r.id
       LEFT JOIN service_completions sc ON sc.agreement_id=sa.id
       LEFT JOIN users professional ON professional.id=r.assigned_consultant_id
       LEFT JOIN LATERAL (SELECT id,status FROM service_payments WHERE request_id=r.id ORDER BY created_at DESC LIMIT 1) latest_payment ON TRUE
       LEFT JOIN LATERAL (SELECT id,proposed_deadline,reason,requested_by FROM service_agreement_extensions WHERE agreement_id=sa.id AND status='PENDING' ORDER BY created_at DESC LIMIT 1) ext ON TRUE
       WHERE r.client_id = $1 AND r.deleted_at IS NULL ORDER BY r.created_at DESC`,
      [req.user.id]
    );
    return res.json({ requests: result.rows });
  }
  if (['CONSULTANT','ADVOCATE'].includes(req.user.role)) {
    const result = await pool.query(
      `SELECT r.id, r.client_id, r.assigned_consultant_id, r.title, r.description, r.category, r.budget_min, r.budget_max,
              r.region, r.service_format, r.status, r.cancellation_reason, r.cancelled_at, r.created_at,
              (SELECT COUNT(*) FROM service_messages m
                 WHERE m.request_id=r.id AND m.sender_id <> $1
                   AND NOT EXISTS (SELECT 1 FROM service_message_reads mr WHERE mr.message_id=m.id AND mr.user_id=$1)
              )::int AS unread_messages_count,
              EXISTS(SELECT 1 FROM proposals p WHERE p.request_id = r.id AND p.consultant_id = $1) AS my_proposal,
              sa.id AS agreement_id, sa.status AS agreement_status, sa.deadline_at AS agreement_deadline_at,
              sa.amount AS agreement_amount, sa.payment_timing AS agreement_payment_timing,
              latest_payment.id AS payment_id, latest_payment.status AS payment_status,
              ext.id AS pending_extension_id, ext.proposed_deadline AS proposed_deadline, ext.reason AS extension_reason, ext.requested_by AS extension_requested_by,
              sc.id AS completion_id, sc.status AS completion_status
       FROM service_requests r
       LEFT JOIN service_agreements sa ON sa.request_id=r.id
       LEFT JOIN service_completions sc ON sc.agreement_id=sa.id
       LEFT JOIN LATERAL (SELECT id,status FROM service_payments WHERE request_id=r.id ORDER BY created_at DESC LIMIT 1) latest_payment ON TRUE
       LEFT JOIN LATERAL (SELECT id,proposed_deadline,reason,requested_by FROM service_agreement_extensions WHERE agreement_id=sa.id AND status='PENDING' ORDER BY created_at DESC LIMIT 1) ext ON TRUE
       WHERE r.deleted_at IS NULL AND (r.status = 'OPEN' OR (r.status IN ('ASSIGNED','CLOSED','CANCELLED') AND r.assigned_consultant_id = $1))
       ORDER BY r.created_at DESC LIMIT 100`,
      [req.user.id]
    );
    return res.json({ requests: result.rows });
  }
  return res.status(403).json({ error: 'FORBIDDEN', message: 'Эта роль не просматривает клиентские заявки.' });
}));

app.get('/api/requests/:id', requireAuth, asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT * FROM service_requests WHERE id = $1 AND deleted_at IS NULL', [req.params.id]);
  const item = result.rows[0];
  if (!item) return res.status(404).json({ error: 'NOT_FOUND', message: 'Заявка не найдена.' });
  const allowed = req.user.role === 'ADMIN' ||
    (req.user.role === 'CLIENT' && item.client_id === req.user.id) ||
    (['CONSULTANT','ADVOCATE'].includes(req.user.role) && item.status === 'OPEN');
  if (!allowed) return res.status(403).json({ error: 'FORBIDDEN', message: 'Нет доступа к этой заявке.' });
  res.json({ request: item });
}));


/* Client request lifecycle: hide unaccepted requests or cancel assigned requests before the agreement is active. */
app.delete('/api/requests/:id', requireAuth, requireRole('CLIENT'), asyncRoute(async (req, res) => {
  const result = await inTransaction(async (client) => {
    const found = await client.query(
      `SELECT r.*, sa.id AS agreement_id, sa.status AS agreement_status
       FROM service_requests r
       LEFT JOIN service_agreements sa ON sa.request_id = r.id
       WHERE r.id = $1
       FOR UPDATE OF r`,
      [req.params.id]
    );
    const row = found.rows[0];
    if (!row || row.client_id !== req.user.id) return { error: 'NOT_FOUND' };
    if (row.deleted_at) return { error: 'ALREADY_DELETED' };
    const accepted = await client.query(
      "SELECT COUNT(*)::int AS count FROM proposals WHERE request_id = $1 AND status = 'ACCEPTED'",
      [row.id]
    );
    if (row.status !== 'OPEN' || row.assigned_consultant_id || row.agreement_id || accepted.rows[0].count > 0) {
      return { error: 'REQUEST_ALREADY_ACCEPTED' };
    }
    await client.query(
      `UPDATE service_requests
       SET status = 'CANCELLED', deleted_at = NOW(), cancelled_at = NOW(),
           cancellation_reason = 'Удалена клиентом до принятия исполнителем', updated_at = NOW()
       WHERE id = $1`,
      [row.id]
    );
    await client.query(
      "UPDATE proposals SET status = 'WITHDRAWN', updated_at = NOW() WHERE request_id = $1 AND status = 'PENDING'",
      [row.id]
    );
    await client.query(
      `INSERT INTO service_case_events(request_id,actor_id,event_type,title,details)
       VALUES($1,$2,'DELETED','Заявка удалена','Клиент удалил заявку до принятия отклика исполнителем.')`,
      [row.id, req.user.id]
    );
    return { id: row.id };
  });
  if (result.error) {
    const status = result.error === 'NOT_FOUND' ? 404 : 409;
    return res.status(status).json({
      error: result.error,
      message: result.error === 'REQUEST_ALREADY_ACCEPTED'
        ? 'Заявку уже приняли в работу. Используйте закрытие заявки до согласования договора.'
        : 'Заявка не найдена или уже удалена.'
    });
  }
  await audit(req.user.id, 'REQUEST_DELETED_BEFORE_ACCEPTANCE', 'SERVICE_REQUEST', result.id);
  res.json({ message: 'Заявка удалена из вашего списка.', requestId: result.id });
}));

app.patch('/api/requests/:id/cancel', requireAuth, requireRole('CLIENT'), asyncRoute(async (req, res) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : 'Отсутствие необходимости';
  if (reason.length < 5 || reason.length > 1000) {
    return res.status(400).json({ error: 'INVALID_CANCELLATION_REASON', message: 'Укажите причину закрытия от 5 до 1000 символов.' });
  }
  const result = await inTransaction(async (client) => {
    const found = await client.query(
      `SELECT r.id, r.client_id, r.assigned_consultant_id, r.status, r.deleted_at,
              sa.id AS agreement_id, sa.status AS agreement_status,
              sa.client_accepted_at, sa.consultant_accepted_at
       FROM service_requests r
       LEFT JOIN service_agreements sa ON sa.request_id = r.id
       WHERE r.id = $1
       FOR UPDATE OF r`,
      [req.params.id]
    );
    const row = found.rows[0];
    if (!row || row.client_id !== req.user.id || row.deleted_at) return { error: 'NOT_FOUND' };
    if (row.status !== 'ASSIGNED' || !row.assigned_consultant_id) return { error: 'REQUEST_NOT_ASSIGNED' };
    const bothAccepted = Boolean(row.client_accepted_at && row.consultant_accepted_at);
    if (bothAccepted || ['ACTIVE', 'COMPLETION_PENDING', 'COMPLETED'].includes(row.agreement_status)) {
      return { error: 'AGREEMENT_ALREADY_ACTIVE' };
    }
    if (row.agreement_status && !['DRAFT', 'PENDING_ACCEPTANCE', 'CANCELLED'].includes(row.agreement_status)) {
      return { error: 'AGREEMENT_CANNOT_BE_CANCELLED' };
    }
    if (row.agreement_id) {
      await client.query(
        "UPDATE service_agreements SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1 AND status IN ('DRAFT','PENDING_ACCEPTANCE')",
        [row.agreement_id]
      );
    }
    await client.query(
      `UPDATE service_requests
       SET status = 'CANCELLED', cancelled_at = NOW(), cancellation_reason = $2, updated_at = NOW()
       WHERE id = $1`,
      [row.id, reason]
    );
    await client.query(
      `INSERT INTO service_case_events(request_id,actor_id,event_type,title,details)
       VALUES($1,$2,'CANCELLED','Заявка закрыта клиентом',$3)`,
      [row.id, req.user.id, reason]
    );
    await client.query(
      `INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id)
       VALUES($1,'REQUEST_CANCELLED','Клиент закрыл заявку до согласования договора',$2,'SERVICE_REQUEST',$3)`,
      [row.assigned_consultant_id, reason.slice(0, 180), row.id]
    );
    return { id: row.id, consultantId: row.assigned_consultant_id };
  });
  if (result.error) {
    const status = result.error === 'NOT_FOUND' ? 404 : 409;
    const messages = {
      REQUEST_NOT_ASSIGNED: 'Закрытие доступно после принятия заявки исполнителем.',
      AGREEMENT_ALREADY_ACTIVE: 'Договор уже согласован обеими сторонами. Закрыть заявку как ненужную нельзя.',
      AGREEMENT_CANNOT_BE_CANCELLED: 'Текущий этап договора не допускает такое закрытие.'
    };
    return res.status(status).json({
      error: result.error,
      message: messages[result.error] || 'Заявка не найдена или уже закрыта.'
    });
  }
  await audit(req.user.id, 'REQUEST_CANCELLED_BEFORE_AGREEMENT', 'SERVICE_REQUEST', result.id, { reason });
  res.json({ message: 'Заявка закрыта. Исполнитель получил уведомление.', requestId: result.id });
}));

app.post('/api/requests/:id/proposals', requireAuth, requireVerifiedConsultant, asyncRoute(async (req, res) => {
  const data = proposalSchema.parse(req.body);
  const request = await pool.query('SELECT id, status FROM service_requests WHERE id = $1', [req.params.id]);
  if (!request.rows[0]) return res.status(404).json({ error: 'NOT_FOUND', message: 'Заявка не найдена.' });
  if (request.rows[0].status !== 'OPEN') {
    return res.status(409).json({ error: 'REQUEST_CLOSED', message: 'Заявка уже не принимает отклики.' });
  }
  const result = await pool.query(
    `INSERT INTO proposals(request_id, consultant_id, price, message)
     VALUES($1,$2,$3,$4) RETURNING *`,
    [req.params.id, req.user.id, data.price, data.message]
  );
  await audit(req.user.id, 'PROPOSAL_CREATED', 'PROPOSAL', result.rows[0].id);
  res.status(201).json({ proposal: result.rows[0] });
}));

app.get('/api/requests/:id/proposals', requireAuth, asyncRoute(async (req, res) => {
  const request = await pool.query('SELECT client_id FROM service_requests WHERE id = $1', [req.params.id]);
  if (!request.rows[0]) return res.status(404).json({ error: 'NOT_FOUND', message: 'Заявка не найдена.' });
  const isOwner = request.rows[0].client_id === req.user.id;
  const isAdmin = req.user.role === 'ADMIN';
  const isConsultant = ['CONSULTANT','ADVOCATE'].includes(req.user.role);
  if (!isOwner && !isAdmin && !isConsultant) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Нет доступа к откликам.' });
  }
  const query = isOwner || isAdmin
    ? `SELECT p.*, u.full_name AS consultant_name FROM proposals p
       JOIN users u ON u.id = p.consultant_id WHERE p.request_id = $1 ORDER BY p.created_at`
    : 'SELECT p.* FROM proposals p WHERE p.request_id = $1 AND p.consultant_id = $2';
  const values = isOwner || isAdmin ? [req.params.id] : [req.params.id, req.user.id];
  const result = await pool.query(query, values);
  res.json({ proposals: result.rows });
}));

app.post('/api/proposals/:id/accept', requireAuth, requireRole('CLIENT'), asyncRoute(async (req, res) => {
  const accepted = await inTransaction(async (client) => {
    const found = await client.query(
      `SELECT p.id AS proposal_id, p.request_id, p.consultant_id, r.client_id, r.status
       FROM proposals p JOIN service_requests r ON r.id = p.request_id
       WHERE p.id = $1 FOR UPDATE OF r, p`,
      [req.params.id]
    );
    const row = found.rows[0];
    if (!row) return { error: 'NOT_FOUND' };
    if (row.client_id !== req.user.id) return { error: 'FORBIDDEN' };
    if (row.status !== 'OPEN') return { error: 'REQUEST_CLOSED' };
    await client.query(
      `UPDATE proposals SET status = CASE WHEN id = $1 THEN 'ACCEPTED' ELSE 'DECLINED' END,
       updated_at = NOW() WHERE request_id = $2`,
      [row.proposal_id, row.request_id]
    );
    await client.query(
      "UPDATE service_requests SET status = 'ASSIGNED', assigned_consultant_id = $2, updated_at = NOW() WHERE id = $1",
      [row.request_id, row.consultant_id]
    );
    return { requestId: row.request_id, consultantId: row.consultant_id };
  });
  if (accepted.error) {
    const code = accepted.error;
    return res.status(code === 'NOT_FOUND' ? 404 : code === 'FORBIDDEN' ? 403 : 409)
      .json({ error: code, message: 'Не удалось принять выбранный отклик.' });
  }
  await audit(req.user.id, 'PROPOSAL_ACCEPTED', 'PROPOSAL', req.params.id);
  res.json({ result: accepted, message: 'Отклик принят. Заявка закреплена за консультантом.' });
}));


/* Private chat for an assigned legal-service request. */
app.get('/api/requests/:id/messages', requireAuth, asyncRoute(async (req,res) => {
  const rel=await pool.query('SELECT id,client_id,assigned_consultant_id FROM service_requests WHERE id=$1',[req.params.id]);
  const r=rel.rows[0];
  if(!r || ![r.client_id,r.assigned_consultant_id].includes(req.user.id) || !r.assigned_consultant_id)
    return res.status(403).json({error:'CHAT_FORBIDDEN',message:'Чат доступен только клиенту и выбранному консультанту.'});
  await pool.query(
    `INSERT INTO service_message_reads(message_id,user_id)
     SELECT m.id,$2 FROM service_messages m
     WHERE m.request_id=$1 AND m.sender_id <> $2
     ON CONFLICT(message_id,user_id) DO NOTHING`,
    [req.params.id,req.user.id]
  );
  const result=await pool.query(
    `SELECT m.id,m.sender_id,m.body,m.created_at,u.full_name AS sender_name,
            a.id AS attachment_id,a.file_name AS attachment_name,a.mime_type AS attachment_mime
     FROM service_messages m JOIN users u ON u.id=m.sender_id
     LEFT JOIN service_message_attachments a ON a.message_id=m.id
     WHERE m.request_id=$1 ORDER BY m.created_at ASC LIMIT 500`,[req.params.id]);
  const messages=[];
  for(const row of result.rows) {
    const item={...row};
    if(row.attachment_id) {
      const file=await pool.query('SELECT storage_path FROM service_message_attachments WHERE id=$1',[row.attachment_id]);
      if(file.rows[0]) item.attachment_url=await createDocumentSignedUrl(file.rows[0].storage_path,300);
    }
    messages.push(item);
  }
  res.json({messages});
}));

app.post('/api/requests/:id/messages', requireAuth, asyncRoute(async (req,res) => {
  const body=typeof req.body?.body==='string'?req.body.body.trim():'';
  if(!body || body.length>5000) return res.status(400).json({error:'INVALID_MESSAGE',message:'Сообщение должно содержать от 1 до 5000 символов.'});
  const rel=await pool.query('SELECT id,client_id,assigned_consultant_id FROM service_requests WHERE id=$1',[req.params.id]);
  const r=rel.rows[0];
  if(!r || !r.assigned_consultant_id || ![r.client_id,r.assigned_consultant_id].includes(req.user.id))
    return res.status(403).json({error:'CHAT_FORBIDDEN',message:'Чат доступен только участникам принятой заявки.'});
  const result=await pool.query(
    'INSERT INTO service_messages(request_id,sender_id,body) VALUES($1,$2,$3) RETURNING id,request_id,sender_id,body,created_at',
    [req.params.id,req.user.id,body]);
  const recipient=req.user.id===r.client_id?r.assigned_consultant_id:r.client_id;
  await pool.query("INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id) VALUES($1,'NEW_CHAT_MESSAGE','Новое сообщение по заявке',$2,'SERVICE_REQUEST',$3)",
    [recipient,body.slice(0,180),req.params.id]);
  res.status(201).json({message:result.rows[0]});
}));

app.post('/api/requests/:id/messages/attachment', requireAuth, asyncRoute(async (req,res) => {
  const rel=await pool.query('SELECT id,client_id,assigned_consultant_id FROM service_requests WHERE id=$1',[req.params.id]);
  const r=rel.rows[0];
  if(!r || !r.assigned_consultant_id || ![r.client_id,r.assigned_consultant_id].includes(req.user.id))
    return res.status(403).json({error:'CHAT_FORBIDDEN',message:'Файлы могут отправлять только участники принятой заявки.'});
  const name=String(req.body?.name||'Файл').trim().slice(0,180);
  const mimeType=req.body?.mimeType;
  const base64=req.body?.base64;
  if(!name || typeof base64!=='string' || !['application/pdf','image/jpeg','image/png'].includes(mimeType))
    return res.status(400).json({error:'INVALID_ATTACHMENT',message:'Поддерживаются PDF, JPG и PNG.'});
  const saved=await saveProfileDocument({ownerType:'CHAT',ownerId:req.params.id,name,mimeType,base64});
  const msg=await pool.query('INSERT INTO service_messages(request_id,sender_id,body) VALUES($1,$2,$3) RETURNING *',
    [req.params.id,req.user.id,'📎 '+name]);
  const att=await pool.query(`INSERT INTO service_message_attachments(message_id,request_id,uploaded_by,file_name,mime_type,storage_path,size_bytes)
    VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,file_name,mime_type`,
    [msg.rows[0].id,req.params.id,req.user.id,saved.name,saved.mimeType,saved.storagePath,saved.sizeBytes]);
  const recipient=req.user.id===r.client_id?r.assigned_consultant_id:r.client_id;
  await pool.query("INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id) VALUES($1,'NEW_CHAT_MESSAGE','Файл в чате',$2,'SERVICE_REQUEST',$3)",
    [recipient,name,req.params.id]);
  res.status(201).json({message:{...msg.rows[0],attachment_id:att.rows[0].id,attachment_name:att.rows[0].file_name,attachment_mime:att.rows[0].mime_type,attachment_url:await createDocumentSignedUrl(saved.storagePath,300)}});
}));

app.delete('/api/chat-attachments/:id', requireAuth, asyncRoute(async (req,res) => {
  const found=await pool.query(`SELECT a.id,a.storage_path,a.message_id,a.uploaded_by,a.request_id,r.client_id,r.assigned_consultant_id
    FROM service_message_attachments a JOIN service_requests r ON r.id=a.request_id WHERE a.id=$1`,[req.params.id]);
  const a=found.rows[0];
  if(!a || a.uploaded_by!==req.user.id || ![a.client_id,a.assigned_consultant_id].includes(req.user.id))
    return res.status(404).json({error:'ATTACHMENT_NOT_FOUND',message:'Файл не найден или вы не можете его удалить.'});
  await deleteStoredDocument(a.storage_path);
  await pool.query('DELETE FROM service_messages WHERE id=$1',[a.message_id]);
  res.json({message:'Вложение удалено из чата.'});
}));

app.post('/api/complaints', requireAuth, requireRole('CLIENT'), asyncRoute(async (req, res) => {
  const data = complaintSchema.parse(req.body);
  if (!data.requestId) {
    return res.status(400).json({ error: 'REQUEST_REQUIRED', message: 'Жалоба должна быть связана с заявкой, по которой клиент работал с консультантом.' });
  }
  const relation = await pool.query(
    `SELECT r.id, r.assigned_consultant_id, cp.chamber_id, cp.verification_status, cp.membership_status
     FROM service_requests r
     JOIN consultant_profiles cp ON cp.user_id = r.assigned_consultant_id
     WHERE r.id = $1 AND r.client_id = $2`,
    [data.requestId, req.user.id]
  );
  const target = relation.rows[0];
  if (!target || target.assigned_consultant_id !== data.respondentConsultantId) {
    return res.status(400).json({ error: 'REQUEST_MISMATCH', message: 'Заявка не связана с этим клиентом и консультантом.' });
  }
  if (!target.chamber_id) {
    return res.status(409).json({ error: 'NO_CHAMBER', message: 'У консультанта пока не указана палата.' });
  }
  const result = await pool.query(
    `INSERT INTO complaints(client_id, respondent_consultant_id, chamber_id, request_id, subject, description, response_due_at)
     SELECT $1,$2,$3,$4,$5,$6,
       CASE WHEN ch.complaint_review_days IS NOT NULL
         THEN NOW() + (ch.complaint_review_days * INTERVAL '1 day')
         ELSE NULL END
     FROM chambers ch WHERE ch.id = $3
     RETURNING id, chamber_id, status, created_at, response_due_at`,
    [req.user.id, data.respondentConsultantId, target.chamber_id, data.requestId, data.subject, data.description]
  );
  await pool.query(
    `INSERT INTO app_notifications(user_id, type, title, body, entity_type, entity_id)
     SELECT u.id, 'COMPLAINT_RECEIVED', 'Поступила жалоба на члена палаты',
       'На консультанта поступила новая жалоба. Откройте раздел жалоб для ознакомления.',
       'COMPLAINT', $2
     FROM users u WHERE u.role = 'CHAMBER' AND u.chamber_id = $1 AND u.status = 'ACTIVE'`,
    [target.chamber_id, result.rows[0].id]
  );
  await pool.query(
    `INSERT INTO app_notifications(user_id, type, title, body, entity_type, entity_id)
     VALUES($1, 'COMPLAINT_RECEIVED', 'На ваш профиль поступила жалоба',
       'Палата получила жалобу. Вы можете ознакомиться с ней в приложении.',
       'COMPLAINT', $2)`,
    [data.respondentConsultantId, result.rows[0].id]
  );
  await audit(req.user.id, 'COMPLAINT_SUBMITTED', 'COMPLAINT', result.rows[0].id, { chamberId: target.chamber_id });
  res.status(201).json({
    complaint: result.rows[0],
    message: 'Жалоба зарегистрирована и направлена в палату консультанта.'
  });
}));


/* Shared complaint discussion for the client, respondent consultant and chamber. */
async function complaintParticipants(complaintId, user) {
  const found = await pool.query(
    'SELECT id, client_id, respondent_consultant_id, chamber_id, status FROM complaints WHERE id=$1', [complaintId]
  );
  const c = found.rows[0];
  if (!c) return { complaint: null, allowed: false };
  const allowed = user.id === c.client_id || user.id === c.respondent_consultant_id ||
    (user.role === 'CHAMBER' && user.chamber_id === c.chamber_id);
  return { complaint: c, allowed };
}

app.get('/api/complaints/:id/messages', requireAuth, asyncRoute(async (req,res) => {
  const access = await complaintParticipants(req.params.id, req.user);
  if (!access.complaint || !access.allowed)
    return res.status(403).json({error:'COMPLAINT_CHAT_FORBIDDEN',message:'Нет доступа к переписке по этой жалобе.'});
  if (access.complaint.status === 'NEW')
    return res.status(409).json({error:'COMPLAINT_NOT_ACCEPTED',message:'Чат откроется после принятия жалобы палатой.'});
  await pool.query(
    `INSERT INTO complaint_message_reads(message_id,user_id)
     SELECT m.id,$2 FROM complaint_messages m WHERE m.complaint_id=$1 AND m.sender_id<>$2
     ON CONFLICT(message_id,user_id) DO NOTHING`,
    [req.params.id,req.user.id]
  );
  const result = await pool.query(
    'SELECT m.id,m.sender_id,m.body,m.created_at,u.full_name AS sender_name,u.role AS sender_role FROM complaint_messages m JOIN users u ON u.id=m.sender_id WHERE m.complaint_id=$1 ORDER BY m.created_at ASC LIMIT 500',
    [req.params.id]
  );
  res.json({messages:result.rows});
}));

app.post('/api/complaints/:id/messages', requireAuth, asyncRoute(async (req,res) => {
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  if (!body || body.length > 5000)
    return res.status(400).json({error:'INVALID_MESSAGE',message:'Сообщение должно содержать от 1 до 5000 символов.'});
  const access = await complaintParticipants(req.params.id, req.user);
  if (!access.complaint || !access.allowed)
    return res.status(403).json({error:'COMPLAINT_CHAT_FORBIDDEN',message:'Нет доступа к переписке по этой жалобе.'});
  if (access.complaint.status === 'NEW')
    return res.status(409).json({error:'COMPLAINT_NOT_ACCEPTED',message:'Дождитесь принятия жалобы палатой.'});
  const saved = await pool.query(
    'INSERT INTO complaint_messages(complaint_id,sender_id,body) VALUES($1,$2,$3) RETURNING id,complaint_id,sender_id,body,created_at',
    [req.params.id,req.user.id,body]
  );
  const c = access.complaint;
  const recipients = new Set([c.client_id,c.respondent_consultant_id]);
  const chamberUsers = await pool.query(
    "SELECT id FROM users WHERE role='CHAMBER' AND chamber_id=$1 AND status='ACTIVE'", [c.chamber_id]
  );
  chamberUsers.rows.forEach(row => recipients.add(row.id));
  recipients.delete(req.user.id);
  for (const recipient of recipients) {
    await pool.query(
      "INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id) VALUES($1,'COMPLAINT_CHAT_MESSAGE','Новое сообщение по жалобе',$2,'COMPLAINT',$3)",
      [recipient,body.slice(0,180),req.params.id]
    );
  }
  await audit(req.user.id,'COMPLAINT_CHAT_MESSAGE_SENT','COMPLAINT',req.params.id);
  res.status(201).json({message:saved.rows[0]});
}));

app.post('/api/requests/:id/gratitude', requireAuth, requireRole('CLIENT'), asyncRoute(async (req,res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (message.length < 5 || message.length > 2000) {
    return res.status(400).json({error:'INVALID_GRATITUDE',message:'Благодарность должна содержать от 5 до 2000 символов.'});
  }
  const relation = await pool.query(
    `SELECT r.id AS request_id, r.assigned_consultant_id AS consultant_id,
            cp.chamber_id, sc.status AS completion_status
     FROM service_requests r
     JOIN consultant_profiles cp ON cp.user_id=r.assigned_consultant_id
     JOIN service_agreements sa ON sa.request_id=r.id
     JOIN service_completions sc ON sc.agreement_id=sa.id
     WHERE r.id=$1 AND r.client_id=$2
     ORDER BY sc.created_at DESC LIMIT 1`,
    [req.params.id,req.user.id]
  );
  const target=relation.rows[0];
  if (!target || target.completion_status !== 'CONFIRMED') {
    return res.status(403).json({error:'GRATITUDE_NOT_ALLOWED',message:'Благодарность можно оставить после подтверждения завершения заказа.'});
  }
  const result=await pool.query(
    `INSERT INTO service_gratitudes(request_id,client_id,consultant_id,chamber_id,message)
     VALUES($1,$2,$3,$4,$5)
     ON CONFLICT(request_id,client_id) DO UPDATE SET message=EXCLUDED.message,updated_at=NOW()
     RETURNING id,request_id,client_id,consultant_id,chamber_id,message,created_at`,
    [target.request_id,req.user.id,target.consultant_id,target.chamber_id,message]
  );
  await pool.query(
    `INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id)
     VALUES($1,'GRATITUDE_RECEIVED','Клиент поблагодарил вас','В вашем профиле появилась благодарность за выполненный заказ.','GRATITUDE',$2)`,
    [target.consultant_id,result.rows[0].id]
  );
  if (target.chamber_id) {
    await pool.query(
      `INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id)
       SELECT u.id,'GRATITUDE_RECEIVED','Благодарность члену палаты',
         'Клиент оставил благодарность вашему члену палаты.','GRATITUDE',$2
       FROM users u WHERE u.role='CHAMBER' AND u.chamber_id=$1 AND u.status='ACTIVE'`,
      [target.chamber_id,result.rows[0].id]
    );
  }
  await audit(req.user.id,'SERVICE_GRATITUDE_CREATED','SERVICE_GRATITUDE',result.rows[0].id);
  res.status(201).json({gratitude:result.rows[0],message:'Благодарность направлена юристу и его палате.'});
}));

app.get('/api/consultant/gratitudes', requireAuth, requireRole('CONSULTANT','ADVOCATE'), asyncRoute(async (req,res) => {
  const result=await pool.query(
    `SELECT g.id,g.message,g.created_at,u.full_name AS client_name,r.title AS request_title
     FROM service_gratitudes g JOIN users u ON u.id=g.client_id
     JOIN service_requests r ON r.id=g.request_id
     WHERE g.consultant_id=$1 ORDER BY g.created_at DESC`,[req.user.id]);
  res.json({gratitudes:result.rows});
}));

app.get('/api/complaints/mine', requireAuth, requireRole('CLIENT'), asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT c.id, c.subject, c.description, c.status, c.resolution,
            c.consultant_response, c.consultant_response_at, c.decision_outcome,
            c.disciplinary_measure, c.corrective_action, c.response_due_at,
            c.chamber_response_at, c.created_at,
            ch.name AS chamber_name, consultant.full_name AS consultant_name, consultant.phone AS consultant_phone,
            cp.office_address AS consultant_office_address, cp.service_id_number AS consultant_service_id,
            cp.registration_number AS consultant_registration_number, cp.region AS consultant_region,
            cp.experience_years AS consultant_experience_years
     FROM complaints c
     JOIN chambers ch ON ch.id = c.chamber_id
     JOIN users consultant ON consultant.id = c.respondent_consultant_id
     LEFT JOIN consultant_profiles cp ON cp.user_id = consultant.id
     WHERE c.client_id = $1 ORDER BY c.created_at DESC`,
    [req.user.id]
  );
  res.json({ complaints: result.rows });
}));

app.get('/api/consultant/complaints', requireAuth, requireRole('CONSULTANT','ADVOCATE'), asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT c.id, c.subject, c.description, c.status, c.consultant_response,
            c.consultant_response_at, c.response_due_at, c.created_at,
            ch.name AS chamber_name, client.id AS client_id, client.full_name AS client_name, client.phone AS client_phone,
            consultant.full_name AS consultant_name, consultant.phone AS consultant_phone,
            cp.office_address AS consultant_office_address, cp.service_id_number AS consultant_service_id,
            cp.registration_number AS consultant_registration_number, cp.region AS consultant_region,
            cp.experience_years AS consultant_experience_years, c.respondent_consultant_id
     FROM complaints c
     JOIN chambers ch ON ch.id = c.chamber_id
     JOIN users client ON client.id = c.client_id
     JOIN users consultant ON consultant.id = c.respondent_consultant_id
     LEFT JOIN consultant_profiles cp ON cp.user_id = consultant.id
     WHERE c.respondent_consultant_id = $1 ORDER BY c.created_at DESC`,
    [req.user.id]
  );
  res.json({ complaints: result.rows });
}));

app.patch('/api/consultant/complaints/:id/response', requireAuth, requireRole('CONSULTANT','ADVOCATE'), asyncRoute(async (req, res) => {
  const response = typeof req.body?.response === 'string' ? req.body.response.trim() : '';
  if (response.length < 10 || response.length > 8000) {
    return res.status(400).json({ error: 'INVALID_RESPONSE', message: 'Ответ должен содержать от 10 до 8000 символов.' });
  }
  const result = await pool.query(
    `UPDATE complaints SET consultant_response = $3, consultant_response_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND respondent_consultant_id = $2 AND status IN ('NEW','UNDER_REVIEW')
     RETURNING id, consultant_response, consultant_response_at, status`,
    [req.params.id, req.user.id, response]
  );
  if (!result.rows[0]) return res.status(404).json({ error: 'COMPLAINT_NOT_FOUND_OR_CLOSED', message: 'Жалоба не найдена, вам не принадлежит или уже завершена.' });
  const client = await pool.query('SELECT client_id FROM complaints WHERE id = $1', [req.params.id]);
  await pool.query(
    `INSERT INTO app_notifications(user_id, type, title, body, entity_type, entity_id)
     VALUES($1, 'CONSULTANT_RESPONSE', 'Юрист направил ответ по вашей жалобе',
       'Ответ консультанта доступен в разделе «Мои жалобы».', 'COMPLAINT', $2)`,
    [client.rows[0].client_id, req.params.id]
  );
  await audit(req.user.id, 'COMPLAINT_CONSULTANT_RESPONSE', 'COMPLAINT', req.params.id);
  res.json({ complaint: result.rows[0], message: 'Ваш ответ направлен клиенту и палате.' });
}));


app.get('/api/chamber/analytics', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req, res) => {
  if (!req.user.chamber_id) return res.status(403).json({ error: 'CHAMBER_NOT_LINKED' });
  const members = await pool.query(
    `SELECT u.id AS consultant_id, u.full_name, cp.experience_years, cp.specialties,
       COALESCE(rv.review_count,0)::int AS review_count,
       COALESCE(rv.avg_rating,0)::numeric(3,2) AS avg_rating,
       COALESCE(j.completed,0)::int AS completed,
       COALESCE(j.active,0)::int AS active,
       COALESCE(j.uncompleted,0)::int AS uncompleted,
       COALESCE(j.total,0)::int AS total,
       COALESCE(cl.complaint_count,0)::int AS complaint_count
     FROM consultant_profiles cp JOIN users u ON u.id=cp.user_id
     LEFT JOIN LATERAL (SELECT COUNT(*) AS review_count, AVG(rating) AS avg_rating FROM service_reviews WHERE subject_id=u.id) rv ON TRUE
     LEFT JOIN LATERAL (
       SELECT COUNT(*) FILTER (WHERE sa.status='COMPLETED') AS completed,
         COUNT(*) FILTER (WHERE sa.status IN ('ACTIVE','COMPLETION_PENDING','PENDING_ACCEPTANCE')) AS active,
         COUNT(*) FILTER (WHERE sa.status IN ('CANCELLED','DISPUTED')) AS uncompleted,
         COUNT(*) AS total
       FROM service_agreements sa WHERE sa.consultant_id=u.id
     ) j ON TRUE
     LEFT JOIN LATERAL (SELECT COUNT(*) AS complaint_count FROM complaints WHERE respondent_consultant_id=u.id) cl ON TRUE
     WHERE cp.chamber_id=$1 AND cp.membership_status='ACTIVE' AND u.status='ACTIVE'
     ORDER BY u.full_name`, [req.user.chamber_id]
  );
  const totals = await pool.query(
    `SELECT COUNT(*) FILTER (WHERE sa.status='COMPLETED')::int AS completed,
       COUNT(*) FILTER (WHERE sa.status IN ('ACTIVE','COMPLETION_PENDING','PENDING_ACCEPTANCE'))::int AS active,
       COUNT(*) FILTER (WHERE sa.status IN ('CANCELLED','DISPUTED'))::int AS uncompleted,
       COUNT(*)::int AS total
     FROM service_agreements sa JOIN consultant_profiles cp ON cp.user_id=sa.consultant_id
     WHERE cp.chamber_id=$1 AND cp.membership_status='ACTIVE'`, [req.user.chamber_id]
  );
  res.json({ consultants: members.rows, totals: totals.rows[0] });
}));

app.get('/api/chamber/notifications', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req,res) => {
  if (!req.user.chamber_id) return res.status(403).json({error:'CHAMBER_NOT_LINKED'});
  const result = await pool.query(
    `SELECT id,type,title,body,entity_type,entity_id,read_at,created_at
     FROM app_notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`, [req.user.id]
  );
  res.json({ notifications: result.rows });
}));

app.get('/api/chamber/gratitudes', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req,res) => {
  if (!req.user.chamber_id) return res.status(403).json({error:'CHAMBER_NOT_LINKED'});
  const result=await pool.query(
    `SELECT g.id,g.message,g.created_at,client.full_name AS client_name,
            consultant.full_name AS consultant_name,r.title AS request_title
     FROM service_gratitudes g
     JOIN users client ON client.id=g.client_id
     JOIN users consultant ON consultant.id=g.consultant_id
     JOIN service_requests r ON r.id=g.request_id
     WHERE g.chamber_id=$1 ORDER BY g.created_at DESC`,[req.user.chamber_id]);
  res.json({gratitudes:result.rows});
}));

app.get('/api/chamber/complaints', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req, res) => {
  if (!req.user.chamber_id) {
    return res.status(403).json({ error: 'CHAMBER_NOT_LINKED', message: 'Учётная запись не привязана к палате.' });
  }
  const result = await pool.query(
    `SELECT c.id, c.subject, c.description, c.status, c.resolution,
            c.consultant_response, c.consultant_response_at, c.decision_outcome,
            c.disciplinary_measure, c.corrective_action, c.response_due_at,
            c.chamber_response_at, c.created_at,
            u.id AS client_id, u.full_name AS client_name, u.phone AS client_phone, consultant.full_name AS consultant_name, consultant.phone AS consultant_phone,
            cp.office_address AS consultant_office_address, cp.service_id_number AS consultant_service_id,
            cp.registration_number AS consultant_registration_number, cp.region AS consultant_region,
            cp.experience_years AS consultant_experience_years, c.respondent_consultant_id, c.request_id
     FROM complaints c
     JOIN users u ON u.id = c.client_id
     JOIN users consultant ON consultant.id = c.respondent_consultant_id
     LEFT JOIN consultant_profiles cp ON cp.user_id = consultant.id
     WHERE c.chamber_id = $1 ORDER BY c.created_at DESC`,
    [req.user.chamber_id]
  );
  res.json({ complaints: result.rows });
}));


app.get('/api/chamber/inquiries', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req, res) => {
  if (!req.user.chamber_id) {
    return res.status(403).json({ error: 'CHAMBER_NOT_LINKED', message: 'Учётная запись не привязана к палате.' });
  }
  const result = await pool.query(
    `SELECT i.id,i.subject,i.message,i.status,i.chamber_response,i.created_at,i.responded_at,
            client.id AS client_id,client.full_name AS client_name,client.phone AS client_phone
     FROM chamber_inquiries i
     JOIN users client ON client.id=i.client_id
     WHERE i.chamber_id=$1
     ORDER BY CASE WHEN i.status='NEW' THEN 0 ELSE 1 END,i.created_at DESC`,
    [req.user.chamber_id]
  );
  res.json({ inquiries: result.rows });
}));

app.patch('/api/chamber/inquiries/:id/response', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req, res) => {
  if (!req.user.chamber_id) {
    return res.status(403).json({ error: 'CHAMBER_NOT_LINKED', message: 'Учётная запись не привязана к палате.' });
  }
  const response = typeof req.body?.response === 'string' ? req.body.response.trim() : '';
  if (response.length < 10 || response.length > 5000) {
    return res.status(400).json({ error: 'INVALID_CHAMBER_RESPONSE', message: 'Ответ должен содержать от 10 до 5000 символов.' });
  }
  const updated = await pool.query(
    `UPDATE chamber_inquiries
     SET chamber_response=$3,status='ANSWERED',responded_by=$4,responded_at=NOW(),updated_at=NOW()
     WHERE id=$1 AND chamber_id=$2
     RETURNING id,client_id,chamber_id,subject,status,chamber_response,responded_at`,
    [req.params.id, req.user.chamber_id, response, req.user.id]
  );
  const inquiry = updated.rows[0];
  if (!inquiry) return res.status(404).json({ error: 'INQUIRY_NOT_FOUND', message: 'Обращение не найдено в вашей палате.' });
  await pool.query(
    `INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id)
     VALUES($1,'CHAMBER_INQUIRY_ANSWER','Палата ответила на ваше обращение',$2,'CHAMBER_INQUIRY',$3)`,
    [inquiry.client_id, 'Ответ по обращению «' + inquiry.subject + '» доступен в разделе «Палаты».', inquiry.id]
  );
  await audit(req.user.id, 'CHAMBER_INQUIRY_ANSWERED', 'CHAMBER_INQUIRY', inquiry.id);
  res.json({ inquiry, message: 'Ответ направлен клиенту.' });
}));

app.patch('/api/chamber/complaints/:id', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req, res) => {
  if (!req.user.chamber_id) return res.status(403).json({ error: 'CHAMBER_NOT_LINKED' });
  const status = req.body?.status;
  const resolution = typeof req.body?.resolution === 'string' ? req.body.resolution.trim() : '';
  const outcome = req.body?.decisionOutcome ?? null;
  const measure = typeof req.body?.disciplinaryMeasure === 'string' ? req.body.disciplinaryMeasure.trim().slice(0,2000) : '';
  const corrective = typeof req.body?.correctiveAction === 'string' ? req.body.correctiveAction.trim().slice(0,4000) : '';
  if (!['UNDER_REVIEW', 'RESOLVED', 'REJECTED'].includes(status)) {
    return res.status(400).json({ error: 'INVALID_STATUS', message: 'Недопустимый статус жалобы.' });
  }
  if (['RESOLVED', 'REJECTED'].includes(status) && resolution.length < 10) {
    return res.status(400).json({ error: 'RESOLUTION_REQUIRED', message: 'Для завершения проверки укажите мотивированный ответ клиенту.' });
  }
  if (outcome && !['VIOLATION_CONFIRMED','NO_VIOLATION','CORRECTION_REQUIRED','REFERRED'].includes(outcome)) {
    return res.status(400).json({ error: 'INVALID_OUTCOME', message: 'Укажите допустимый итог рассмотрения.' });
  }
  if (status === 'RESOLVED' && !outcome) {
    return res.status(400).json({ error: 'OUTCOME_REQUIRED', message: 'Для завершения рассмотрения укажите итог проверки.' });
  }
  if (outcome === 'VIOLATION_CONFIRMED' && !measure && !corrective) {
    return res.status(400).json({ error: 'ACTION_REQUIRED', message: 'Укажите применённую меру либо действие по устранению нарушения.' });
  }
  const result = await pool.query(
    `UPDATE complaints SET status = $3::varchar(20), resolution = NULLIF($4, ''),
       decision_outcome = COALESCE($6, decision_outcome),
       disciplinary_measure = COALESCE(NULLIF($7, ''), disciplinary_measure),
       corrective_action = COALESCE(NULLIF($8, ''), corrective_action),
       reviewed_by = $5,
       reviewed_at = CASE WHEN $3::varchar(20) IN ('RESOLVED'::varchar, 'REJECTED'::varchar) THEN NOW() ELSE reviewed_at END,
       chamber_response_at = CASE WHEN $3::varchar(20) IN ('RESOLVED'::varchar, 'REJECTED'::varchar) THEN NOW() ELSE chamber_response_at END,
       updated_at = NOW()
     WHERE id = $1 AND chamber_id = $2
     RETURNING id, status, resolution, decision_outcome, disciplinary_measure,
               corrective_action, chamber_response_at, response_due_at`,
    [req.params.id, req.user.chamber_id, status, resolution, req.user.id, outcome, measure, corrective]
  );
  if (!result.rows[0]) return res.status(404).json({ error: 'NOT_FOUND', message: 'Жалоба не найдена в вашей палате.' });
  if (['RESOLVED','REJECTED'].includes(status)) {
    const client = await pool.query('SELECT client_id, respondent_consultant_id FROM complaints WHERE id = $1', [req.params.id]);
    await pool.query(
      `INSERT INTO app_notifications(user_id, type, title, body, entity_type, entity_id)
       VALUES($1, 'CHAMBER_DECISION', 'Палата направила ответ по жалобе',
         'Результат проверки и принятые меры доступны в разделе «Мои жалобы».', 'COMPLAINT', $2)`,
      [client.rows[0].client_id, req.params.id]
    );
    await pool.query(
      `INSERT INTO app_notifications(user_id, type, title, body, entity_type, entity_id)
       VALUES($1, 'CHAMBER_DECISION', 'Палата приняла решение по жалобе',
         'Ознакомьтесь с результатом дисциплинарного рассмотрения.', 'COMPLAINT', $2)`,
      [client.rows[0].respondent_consultant_id, req.params.id]
    );
  }
  await audit(req.user.id, 'COMPLAINT_STATUS_CHANGED', 'COMPLAINT', req.params.id, { status, outcome });
  res.json({ complaint: result.rows[0], message: 'Результат рассмотрения сохранён. Клиент и консультант уведомлены.' });
}));

app.get('/api/chamber/complaint-policy', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req,res) => {
  if (!req.user.chamber_id) return res.status(403).json({ error: 'CHAMBER_NOT_LINKED' });
  const result = await pool.query(
    'SELECT complaint_review_days, complaint_review_basis FROM chambers WHERE id = $1',
    [req.user.chamber_id]
  );
  res.json({ policy: result.rows[0] });
}));

app.patch('/api/chamber/complaint-policy', requireAuth, requireRole('CHAMBER'), asyncRoute(async (req,res) => {
  if (!req.user.chamber_id) return res.status(403).json({ error: 'CHAMBER_NOT_LINKED' });
  const days = Number(req.body?.reviewDays);
  const basis = typeof req.body?.basis === 'string' ? req.body.basis.trim() : '';
  if (!Number.isInteger(days) || days < 1 || days > 180 || basis.length < 10 || basis.length > 1000) {
    return res.status(400).json({ error: 'INVALID_POLICY', message: 'Укажите срок от 1 до 180 календарных дней и основание из действующих правил палаты.' });
  }
  const result = await pool.query(
    `UPDATE chambers SET complaint_review_days = $2, complaint_review_basis = $3, updated_at = NOW()
     WHERE id = $1 RETURNING complaint_review_days, complaint_review_basis`,
    [req.user.chamber_id, days, basis]
  );
  await pool.query(
    `UPDATE complaints SET response_due_at = created_at + ($2::text || ' days')::interval, updated_at = NOW()
     WHERE chamber_id = $1 AND status IN ('NEW','UNDER_REVIEW')`,
    [req.user.chamber_id, days]
  );
  res.json({ policy: result.rows[0], message: 'Контрольный срок сохранён и применён к открытым жалобам. Укажите в основании конкретный пункт действующих правил палаты.' });
}));


/* Service agreement lifecycle */
app.post('/api/requests/:id/agreement', requireAuth, requireRole('CLIENT'), asyncRoute(async (req, res) => {
  const { amount, paymentMethod, paymentTiming, startAt, deadlineAt, workList, clientRequirements, additionalTerms } = req.body || {};
  const price = Number(amount);
  const start = new Date(startAt);
  const deadline = new Date(deadlineAt);
  if (!Number.isFinite(price) || price < 0 || !['BANK_TRANSFER','CASH'].includes(paymentMethod) ||
      !['BEFORE','AFTER','MILESTONE'].includes(paymentTiming) || !Number.isFinite(start.getTime()) ||
      !Number.isFinite(deadline.getTime()) || deadline < start || !Array.isArray(workList) ||
      workList.length < 1 || workList.length > 30 || typeof clientRequirements !== 'string' || clientRequirements.trim().length < 10) {
    return res.status(400).json({ error: 'INVALID_AGREEMENT', message: 'Проверьте сумму, способ и срок оплаты, даты, перечень работ и требования клиента.' });
  }
  const request = await pool.query(
    "SELECT id, client_id, assigned_consultant_id, status FROM service_requests WHERE id = $1",
    [req.params.id]
  );
  const row = request.rows[0];
  if (!row || row.client_id !== req.user.id || row.status !== 'ASSIGNED') {
    return res.status(404).json({ error: 'ASSIGNED_REQUEST_NOT_FOUND', message: 'Активная заявка с выбранным консультантом не найдена.' });
  }
  const result = await pool.query(
    `INSERT INTO service_agreements
      (request_id, client_id, consultant_id, amount, payment_method, payment_timing,
       start_at, deadline_at, work_list, client_requirements, additional_terms, status)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,'PENDING_ACCEPTANCE')
     RETURNING *`,
    [row.id, row.client_id, row.assigned_consultant_id, price, paymentMethod, paymentTiming,
      start.toISOString(), deadline.toISOString(), JSON.stringify(workList), clientRequirements.trim(),
      typeof additionalTerms === 'string' ? additionalTerms.slice(0,5000) : '']
  );
  await audit(req.user.id, 'SERVICE_AGREEMENT_CREATED', 'SERVICE_AGREEMENT', result.rows[0].id);
  res.status(201).json({ agreement: result.rows[0], message: 'Типовой договор сформирован и направлен консультанту на согласование.' });
}));

app.get('/api/agreements/:id', requireAuth, asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT * FROM service_agreements WHERE id = $1', [req.params.id]);
  const agreement = result.rows[0];
  if (!agreement) return res.status(404).json({ error: 'NOT_FOUND' });
  if (![agreement.client_id, agreement.consultant_id, req.user.role === 'ADMIN' ? req.user.id : null].includes(req.user.id)) {
    return res.status(403).json({ error: 'FORBIDDEN' });
  }
  res.json({ agreement, template: 'Типовой договор оказания юридических услуг. Согласованные сторонами условия являются частью договора; перед запуском в промышленную эксплуатацию текст шаблона должен пройти юридическую проверку на соответствие законодательству Республики Казахстан.' });
}));


function sendWordDocument(res, html, fileName) {
  res.status(200).set({
    'Content-Type': 'application/msword; charset=utf-8',
    'Content-Disposition': 'attachment; filename="' + fileName + '"',
    'Cache-Control': 'private, no-store, max-age=0'
  }).send('\uFEFF' + html);
}

app.get('/api/agreements/:id/document', requireAuth, asyncRoute(async (req, res) => {
  const found = await pool.query(
    `SELECT sa.*, r.title AS request_title, r.description AS request_description,
            r.category AS request_category, r.region,
            cu.full_name AS client_full_name, cu.phone AS client_phone,
            su.full_name AS consultant_full_name, su.phone AS consultant_phone,
            su.role AS consultant_role, cp.registration_number, ch.name AS chamber_name
     FROM service_agreements sa
     JOIN service_requests r ON r.id = sa.request_id
     JOIN users cu ON cu.id = sa.client_id
     JOIN users su ON su.id = sa.consultant_id
     LEFT JOIN consultant_profiles cp ON cp.user_id = sa.consultant_id
     LEFT JOIN chambers ch ON ch.id = cp.chamber_id
     WHERE sa.id = $1`,
    [req.params.id]
  );
  const agreement = found.rows[0];
  if (!agreement || ![agreement.client_id, agreement.consultant_id].includes(req.user.id)) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'Договор не найден или доступ запрещён.' });
  }
  if (!['ACTIVE', 'COMPLETION_PENDING', 'COMPLETED'].includes(agreement.status) ||
      !agreement.client_accepted_at || !agreement.consultant_accepted_at) {
    return res.status(409).json({ error: 'AGREEMENT_NOT_CONFIRMED', message: 'Скачать договор можно после подтверждения обеими сторонами.' });
  }
  const html = createAgreementWordHtml(agreement);
  sendWordDocument(res, html, 'Dogovor-' + String(agreement.id).slice(0, 8) + '.doc');
}));

app.get('/api/agreements/:id/act', requireAuth, asyncRoute(async (req, res) => {
  const found = await pool.query(
    `SELECT sa.*, r.title AS request_title, r.region,
            cu.full_name AS client_full_name, cu.phone AS client_phone,
            su.full_name AS consultant_full_name, su.phone AS consultant_phone,
            cp.registration_number, ch.name AS chamber_name,
            sc.id AS completion_id, sc.status AS completion_status,
            sc.completion_note, sc.client_confirmed_at, sc.consultant_confirmed_at,
            sc.updated_at AS completion_updated_at
     FROM service_agreements sa
     JOIN service_requests r ON r.id = sa.request_id
     JOIN users cu ON cu.id = sa.client_id
     JOIN users su ON su.id = sa.consultant_id
     JOIN service_completions sc ON sc.agreement_id = sa.id
     LEFT JOIN consultant_profiles cp ON cp.user_id = sa.consultant_id
     LEFT JOIN chambers ch ON ch.id = cp.chamber_id
     WHERE sa.id = $1`,
    [req.params.id]
  );
  const row = found.rows[0];
  if (!row || ![row.client_id, row.consultant_id].includes(req.user.id)) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'Акт не найден или доступ запрещён.' });
  }
  if (row.completion_status !== 'CONFIRMED' || !row.client_confirmed_at || !row.consultant_confirmed_at) {
    return res.status(409).json({ error: 'COMPLETION_NOT_CONFIRMED', message: 'Скачать акт можно после взаимного подтверждения завершения услуги.' });
  }
  const completion = {
    id: row.completion_id,
    completion_note: row.completion_note,
    client_confirmed_at: row.client_confirmed_at,
    consultant_confirmed_at: row.consultant_confirmed_at,
    updated_at: row.completion_updated_at
  };
  const html = createServiceActWordHtml(row, completion);
  sendWordDocument(res, html, 'Akt-uslug-' + String(row.completion_id).slice(0, 8) + '.doc');
}));

app.patch('/api/agreements/:id/accept', requireAuth, asyncRoute(async (req, res) => {
  const result = await inTransaction(async (client) => {
    const found = await client.query('SELECT * FROM service_agreements WHERE id = $1 FOR UPDATE', [req.params.id]);
    const a = found.rows[0];
    if (!a || ![a.client_id, a.consultant_id].includes(req.user.id)) return null;
    if (!['PENDING_ACCEPTANCE','ACTIVE'].includes(a.status)) return { conflict: true };
    const field = req.user.id === a.client_id ? 'client_accepted_at' : 'consultant_accepted_at';
    await client.query(`UPDATE service_agreements SET ${field} = COALESCE(${field}, NOW()), updated_at = NOW() WHERE id = $1`, [a.id]);
    const updated = await client.query(
      `UPDATE service_agreements SET status = CASE
         WHEN client_accepted_at IS NOT NULL AND consultant_accepted_at IS NOT NULL THEN 'ACTIVE'
         ELSE 'PENDING_ACCEPTANCE' END, updated_at = NOW()
       WHERE id = $1 RETURNING *`, [a.id]);
    return updated.rows[0];
  });
  if (!result) return res.status(404).json({ error: 'NOT_FOUND_OR_FORBIDDEN' });
  if (result.conflict) return res.status(409).json({ error: 'AGREEMENT_NOT_PENDING' });
  await audit(req.user.id, 'SERVICE_AGREEMENT_ACCEPTED', 'SERVICE_AGREEMENT', req.params.id);
  res.json({ agreement: result, message: result.status === 'ACTIVE' ? 'Договор согласован обеими сторонами. Работы можно начинать.' : 'Ваше согласие сохранено. Ожидается вторая сторона.' });
}));

app.post('/api/agreements/:id/extensions', requireAuth, asyncRoute(async (req,res) => {
  const proposedDeadline=new Date(req.body?.proposedDeadline);
  const reason=typeof req.body?.reason==='string'?req.body.reason.trim():'';
  if(!Number.isFinite(proposedDeadline.getTime()) || proposedDeadline<=new Date() || reason.length<10 || reason.length>2000)
    return res.status(400).json({error:'INVALID_EXTENSION',message:'Укажите будущую дату и время и причину продления не короче 10 символов.'});
  const found=await pool.query("SELECT id,client_id,consultant_id,deadline_at,status FROM service_agreements WHERE id=$1",[req.params.id]);
  const a=found.rows[0];
  if(!a || ![a.client_id,a.consultant_id].includes(req.user.id)) return res.status(404).json({error:'NOT_FOUND'});
  if(a.status!=='ACTIVE') return res.status(409).json({error:'AGREEMENT_NOT_ACTIVE',message:'Продлить можно только действующий договор.'});
  if(proposedDeadline<=new Date(a.deadline_at)) return res.status(400).json({error:'DEADLINE_NOT_EXTENDED',message:'Новая дата должна быть позже действующего срока.'});
  const pending=await pool.query("SELECT id FROM service_agreement_extensions WHERE agreement_id=$1 AND status='PENDING'",[a.id]);
  if(pending.rows.length) return res.status(409).json({error:'EXTENSION_PENDING',message:'Сначала дождитесь ответа по предыдущему запросу.'});
  const result=await pool.query(`INSERT INTO service_agreement_extensions(agreement_id,requested_by,proposed_deadline,reason)
    VALUES($1,$2,$3,$4) RETURNING *`,[a.id,req.user.id,proposedDeadline.toISOString(),reason]);
  const recipient=req.user.id===a.client_id?a.consultant_id:a.client_id;
  await pool.query("INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id) VALUES($1,'DEADLINE_EXTENSION','Запрос на продление срока',$2,'SERVICE_AGREEMENT',$3)",
    [recipient,reason.slice(0,180),a.id]);
  res.status(201).json({extension:result.rows[0],message:'Запрос на продление отправлен второй стороне. Срок изменится только после её согласия.'});
}));

app.patch('/api/agreement-extensions/:id/respond', requireAuth, asyncRoute(async (req,res) => {
  const decision=req.body?.decision;
  if(!['ACCEPT','REJECT'].includes(decision)) return res.status(400).json({error:'INVALID_DECISION'});
  const result=await inTransaction(async(client)=>{
    const found=await client.query(`SELECT e.*,a.client_id,a.consultant_id,a.request_id FROM service_agreement_extensions e
      JOIN service_agreements a ON a.id=e.agreement_id WHERE e.id=$1 FOR UPDATE OF e,a`,[req.params.id]);
    const e=found.rows[0];
    if(!e || ![e.client_id,e.consultant_id].includes(req.user.id) || e.requested_by===req.user.id) return null;
    if(e.status!=='PENDING') return {conflict:true};
    const updated=await client.query("UPDATE service_agreement_extensions SET status=$2,responded_by=$3,responded_at=NOW() WHERE id=$1 RETURNING *",
      [e.id,decision==='ACCEPT'?'ACCEPTED':'REJECTED',req.user.id]);
    if(decision==='ACCEPT') {
      await client.query('UPDATE service_agreements SET deadline_at=$2,updated_at=NOW() WHERE id=$1',[e.agreement_id,e.proposed_deadline]);
      await client.query('UPDATE service_requests SET deadline_at=$2 WHERE id=$1',[e.request_id,e.proposed_deadline]);
    }
    return updated.rows[0];
  });
  if(!result) return res.status(404).json({error:'NOT_FOUND_OR_FORBIDDEN'});
  if(result.conflict) return res.status(409).json({error:'EXTENSION_ALREADY_ANSWERED'});
  res.json({extension:result,message:decision==='ACCEPT'?'Продление согласовано. Новый срок вступил в силу.':'Запрос на продление отклонён.'});
}));

app.post('/api/agreements/:id/completion', requireAuth, asyncRoute(async (req, res) => {
  const agreement = await pool.query("SELECT id, client_id, consultant_id, status FROM service_agreements WHERE id = $1", [req.params.id]);
  const a = agreement.rows[0];
  if (!a || ![a.client_id, a.consultant_id].includes(req.user.id)) return res.status(404).json({ error: 'NOT_FOUND' });
  if (a.status !== 'ACTIVE' && a.status !== 'COMPLETION_PENDING') return res.status(409).json({ error: 'AGREEMENT_NOT_ACTIVE' });
  const note = typeof req.body?.completionNote === 'string' ? req.body.completionNote.trim().slice(0,5000) : '';
  const result = await pool.query(
    `INSERT INTO service_completions(agreement_id, initiated_by, completion_note)
     VALUES($1,$2,$3) ON CONFLICT(agreement_id) DO UPDATE SET
       initiated_by = EXCLUDED.initiated_by, completion_note = EXCLUDED.completion_note,
       status = 'PENDING', client_confirmed_at = NULL, consultant_confirmed_at = NULL, updated_at = NOW()
     RETURNING *`, [a.id, req.user.id, note]);
  await pool.query("UPDATE service_agreements SET status = 'COMPLETION_PENDING', updated_at = NOW() WHERE id = $1", [a.id]);
  res.status(201).json({ completion: result.rows[0], message: 'Соглашение об окончании услуги направлено второй стороне.' });
}));

app.patch('/api/completions/:id/confirm', requireAuth, asyncRoute(async (req, res) => {
  const result = await inTransaction(async (client) => {
    const found = await client.query(
      `SELECT sc.*, sa.client_id, sa.consultant_id, sa.request_id
       FROM service_completions sc JOIN service_agreements sa ON sa.id = sc.agreement_id
       WHERE sc.id = $1 FOR UPDATE OF sc, sa`, [req.params.id]);
    const c = found.rows[0];
    if (!c || ![c.client_id, c.consultant_id].includes(req.user.id)) return null;
    if (c.status !== 'PENDING') return { conflict: true };
    const field = req.user.id === c.client_id ? 'client_confirmed_at' : 'consultant_confirmed_at';
    await client.query(`UPDATE service_completions SET ${field} = COALESCE(${field}, NOW()), updated_at = NOW() WHERE id = $1`, [c.id]);
    const updated = await client.query(
      `UPDATE service_completions SET status = CASE
         WHEN client_confirmed_at IS NOT NULL AND consultant_confirmed_at IS NOT NULL THEN 'CONFIRMED'
         ELSE 'PENDING' END, updated_at = NOW() WHERE id = $1 RETURNING *`, [c.id]);
    if (updated.rows[0].status === 'CONFIRMED') {
      await client.query("UPDATE service_agreements SET status = 'COMPLETED', updated_at = NOW() WHERE id = $1", [c.agreement_id]);
      await client.query("UPDATE service_requests SET status = 'CLOSED', updated_at = NOW() WHERE id = $1", [c.request_id]);
    }
    return updated.rows[0];
  });
  if (!result) return res.status(404).json({ error: 'NOT_FOUND_OR_FORBIDDEN' });
  if (result.conflict) return res.status(409).json({ error: 'COMPLETION_ALREADY_FINAL' });
  res.json({ completion: result, message: result.status === 'CONFIRMED' ? 'Обе стороны подтвердили завершение услуги. Теперь можно оставить оценки.' : 'Подтверждение сохранено. Ожидается вторая сторона.' });
}));

app.post('/api/agreements/:id/review', requireAuth, asyncRoute(async (req, res) => {
  const rating = Number(req.body?.rating);
  const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim().slice(0,2000) : '';
  const score = key => req.body?.[key] === undefined || req.body?.[key] === null ? null : Number(req.body[key]);
  const qualityScore=score('qualityScore'), deadlineScore=score('deadlineScore'),
    communicationScore=score('communicationScore'), resultScore=score('resultScore');
  if ([qualityScore,deadlineScore,communicationScore,resultScore].some(v=>v!==null&&(!Number.isInteger(v)||v<0||v>10)))
    return res.status(400).json({error:'INVALID_DIMENSION_SCORE',message:'Каждый дополнительный показатель должен быть целым числом от 0 до 10.'});
  if (!Number.isInteger(rating) || rating < 0 || rating > 10) return res.status(400).json({ error: 'INVALID_RATING', message: 'Оценка должна быть целым числом от 0 до 10.' });
  const agreement = await pool.query(
    `SELECT sa.request_id, sa.client_id, sa.consultant_id, sc.status AS completion_status
     FROM service_agreements sa JOIN service_completions sc ON sc.agreement_id = sa.id
     WHERE sa.id = $1`, [req.params.id]);
  const a = agreement.rows[0];
  if (!a || a.completion_status !== 'CONFIRMED' || ![a.client_id,a.consultant_id].includes(req.user.id)) {
    return res.status(403).json({ error: 'REVIEW_NOT_ALLOWED', message: 'Оценка доступна участникам после взаимного подтверждения завершения услуги.' });
  }
  const subjectId = req.user.id === a.client_id ? a.consultant_id : a.client_id;
  const result = await pool.query(
    `INSERT INTO service_reviews(request_id, reviewer_id, subject_id, rating, comment, quality_score, deadline_score, communication_score, result_score)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT(request_id, reviewer_id) DO UPDATE
       SET rating = EXCLUDED.rating, comment = EXCLUDED.comment,
           quality_score=EXCLUDED.quality_score, deadline_score=EXCLUDED.deadline_score,
           communication_score=EXCLUDED.communication_score, result_score=EXCLUDED.result_score
     RETURNING *`,
    [a.request_id, req.user.id, subjectId, rating, comment, qualityScore, deadlineScore, communicationScore, resultScore]);
  await audit(req.user.id, 'SERVICE_REVIEW_CREATED', 'SERVICE_REVIEW', result.rows[0].id);
  res.status(201).json({ review: result.rows[0], message: 'Оценка и отзыв опубликованы в профиле.' });
}));

app.get('/api/profiles/:id/reputation', requireAuth, asyncRoute(async (req, res) => {
  const user = await pool.query("SELECT id, full_name, role, avatar_url, status FROM users WHERE id = $1", [req.params.id]);
  if (!user.rows[0] || user.rows[0].status !== 'ACTIVE') return res.status(404).json({ error: 'PROFILE_NOT_FOUND' });
  const [reviews, summary, complaintSummary, gratitudes, gratitudeSummary] = await Promise.all([
    pool.query(`SELECT r.rating, r.comment, r.created_at, u.full_name AS reviewer_name, u.role AS reviewer_role
      FROM service_reviews r JOIN users u ON u.id = r.reviewer_id WHERE r.subject_id = $1 ORDER BY r.created_at DESC LIMIT 100`, [req.params.id]),
    pool.query(`SELECT COUNT(*)::int AS count, COALESCE(ROUND(AVG(rating),2),0) AS average,
      COALESCE(ROUND(AVG(quality_score),2),0) AS quality_average,
      COALESCE(ROUND(AVG(deadline_score),2),0) AS deadline_average,
      COALESCE(ROUND(AVG(communication_score),2),0) AS communication_average,
      COALESCE(ROUND(AVG(result_score),2),0) AS result_average
      FROM service_reviews WHERE subject_id = $1`, [req.params.id]),
    pool.query("SELECT COUNT(*)::int AS count FROM complaints WHERE respondent_consultant_id = $1", [req.params.id]),
    pool.query(`SELECT g.message,g.created_at,u.full_name AS client_name
      FROM service_gratitudes g JOIN users u ON u.id=g.client_id
      WHERE g.consultant_id=$1 ORDER BY g.created_at DESC LIMIT 100`,[req.params.id]),
    pool.query('SELECT COUNT(*)::int AS count FROM service_gratitudes WHERE consultant_id=$1',[req.params.id])
  ]);
  res.json({ profile: user.rows[0], rating: summary.rows[0], reviews: reviews.rows,
    complaint_count: complaintSummary.rows[0].count,
    gratitudes: gratitudes.rows, gratitude_count: gratitudeSummary.rows[0].count,
    privacy_note: 'Содержание жалоб доступно только сторонам обращения и соответствующей палате. Благодарности публикуются отдельно.' });
}));

app.put('/api/profile/avatar', requireAuth, asyncRoute(async (req, res) => {
  const avatarUrl = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl.trim() : '';
  if (avatarUrl && (!/^https:\/\//i.test(avatarUrl) || avatarUrl.length > 2000)) {
    return res.status(400).json({ error: 'INVALID_AVATAR_URL', message: 'Укажите защищённую HTTPS-ссылку на фотографию.' });
  }
  const result = await pool.query('UPDATE users SET avatar_url = NULLIF($2, \'\'), updated_at = NOW() WHERE id = $1 RETURNING id, avatar_url', [req.user.id, avatarUrl]);
  res.json({ profile: result.rows[0], message: 'Ссылка на фотографию профиля сохранена.' });
}));

app.delete('/api/account', requireAuth, requireRole('CLIENT','CONSULTANT','ADVOCATE','CHAMBER'), asyncRoute(async (req, res) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password) {
    return res.status(400).json({
      error: 'PASSWORD_REQUIRED',
      message: 'Для удаления профиля подтвердите пароль.'
    });
  }

  const verified = await pool.query(
    "SELECT id,password_hash,status,deleted_at FROM users WHERE id=$1",
    [req.user.id]
  );
  const account = verified.rows[0];
  if (!account || account.status !== 'ACTIVE' || account.deleted_at) {
    return res.status(410).json({ error: 'ACCOUNT_ALREADY_DELETED', message: 'Профиль уже удалён.' });
  }
  if (!(await bcrypt.compare(password, account.password_hash))) {
    return res.status(401).json({
      error: 'PASSWORD_INVALID',
      message: 'Пароль указан неверно. Профиль не удалён.'
    });
  }

  const deletion = await inTransaction(async (client) => {
    const locked = await client.query(
      `SELECT id,role,chamber_id,avatar_url,status,deleted_at
       FROM users WHERE id=$1 FOR UPDATE`,
      [req.user.id]
    );
    const user = locked.rows[0];
    if (!user || user.status !== 'ACTIVE' || user.deleted_at) return { error: 'ACCOUNT_ALREADY_DELETED' };

    const chamberResult = await client.query(
      `SELECT id,avatar_url FROM chambers
       WHERE created_by=$1 OR id=$2
       FOR UPDATE`,
      [user.id, user.chamber_id]
    );
    const chamberIds = chamberResult.rows.map((row) => row.id);
    const chamberIdList = chamberIds;

    const consultantProfile = await client.query(
      'SELECT avatar_url FROM consultant_profiles WHERE user_id=$1',
      [user.id]
    );
    const storedFiles = new Set();
    for (const value of [
      user.avatar_url,
      consultantProfile.rows[0]?.avatar_url,
      ...chamberResult.rows.map((row) => row.avatar_url)
    ]) {
      if (typeof value === 'string' && value.trim() && !/^https?:\/\//i.test(value)) storedFiles.add(value);
    }

    const profileFiles = await client.query(
      `SELECT storage_path FROM profile_documents
       WHERE uploaded_by=$1 OR owner_id=$1 OR owner_id=ANY($2::uuid[])`,
      [user.id, chamberIdList]
    );
    for (const row of profileFiles.rows) storedFiles.add(row.storage_path);

    const serviceFiles = await client.query(
      'SELECT storage_path FROM service_message_attachments WHERE uploaded_by=$1',
      [user.id]
    );
    for (const row of serviceFiles.rows) storedFiles.add(row.storage_path);

    const directFiles = await client.query(
      `SELECT a.storage_path
       FROM direct_message_attachments a
       WHERE a.uploaded_by=$1 OR a.conversation_id IN (
         SELECT id FROM direct_conversations
         WHERE participant_one_id=$1 OR participant_two_id=$1
       )`,
      [user.id]
    );
    for (const row of directFiles.rows) storedFiles.add(row.storage_path);

    // Remove uploaded documents, private notifications and credentials first.
    await client.query(
      `DELETE FROM profile_documents
       WHERE uploaded_by=$1 OR owner_id=$1 OR owner_id=ANY($2::uuid[])`,
      [user.id, chamberIdList]
    );
    await client.query('DELETE FROM service_message_attachments WHERE uploaded_by=$1', [user.id]);
    await client.query('DELETE FROM service_messages WHERE sender_id=$1', [user.id]);
    await client.query('DELETE FROM app_notifications WHERE user_id=$1', [user.id]);
    await client.query('DELETE FROM push_tokens WHERE user_id=$1', [user.id]);
    await client.query('DELETE FROM ai_conversations WHERE user_id=$1', [user.id]);

    // Keep empty conversation shells for the other participant; erase all private messages and files.
    await client.query(
      'DELETE FROM direct_messages WHERE sender_id=$1 OR recipient_id=$1',
      [user.id]
    );

    await client.query('DELETE FROM service_message_reads WHERE user_id=$1', [user.id]);
    await client.query('DELETE FROM complaint_message_reads WHERE user_id=$1', [user.id]);
    await client.query(
      `DELETE FROM chamber_consultant_message_reads WHERE user_id=$1 OR message_id IN (
         SELECT id FROM chamber_consultant_messages
         WHERE consultant_id=$1 OR sender_id=$1 OR chamber_id=ANY($2::uuid[])
       )`,
      [user.id, chamberIdList]
    );

    await client.query('DELETE FROM complaint_messages WHERE sender_id=$1', [user.id]);
    await client.query(
      `DELETE FROM complaints
       WHERE client_id=$1 OR respondent_consultant_id=$1 OR chamber_id=ANY($2::uuid[])`,
      [user.id, chamberIdList]
    );

    await client.query('DELETE FROM service_reviews WHERE reviewer_id=$1 OR subject_id=$1', [user.id]);
    await client.query('DELETE FROM profile_comments WHERE author_id=$1 OR subject_id=$1', [user.id]);
    await client.query('DELETE FROM service_gratitudes WHERE client_id=$1 OR consultant_id=$1', [user.id]);
    await client.query('DELETE FROM proposals WHERE consultant_id=$1', [user.id]);
    await client.query('DELETE FROM service_case_events WHERE actor_id=$1', [user.id]);

    // Requests created by the account are removed with their local contracts, completion records and payments.
    const ownedRequests = await client.query(
      'SELECT id FROM service_requests WHERE client_id=$1',
      [user.id]
    );
    const ownedRequestIds = ownedRequests.rows.map((row) => row.id);
    const ownedAgreements = await client.query(
      'SELECT id FROM service_agreements WHERE client_id=$1 OR request_id=ANY($2::uuid[])',
      [user.id, ownedRequestIds]
    );
    const ownedAgreementIds = ownedAgreements.rows.map((row) => row.id);

    await client.query(
      `DELETE FROM service_payments
       WHERE client_id=$1 OR request_id=ANY($2::uuid[]) OR agreement_id=ANY($3::uuid[])`,
      [user.id, ownedRequestIds, ownedAgreementIds]
    );
    await client.query(
      'DELETE FROM service_completions WHERE agreement_id=ANY($1::uuid[]) OR initiated_by=$2',
      [ownedAgreementIds, user.id]
    );
    await client.query(
      `DELETE FROM service_agreement_extensions
       WHERE agreement_id=ANY($1::uuid[]) OR requested_by=$2 OR responded_by=$2`,
      [ownedAgreementIds, user.id]
    );
    await client.query(
      'DELETE FROM service_agreements WHERE client_id=$1 OR request_id=ANY($2::uuid[])',
      [user.id, ownedRequestIds]
    );
    await client.query('DELETE FROM service_requests WHERE client_id=$1', [user.id]);

    // Work assigned to a deleted professional remains visible to the client as a cancelled case,
    // with the linked user row serving only as a deletion marker.
    if (['CONSULTANT','ADVOCATE'].includes(user.role)) {
      await client.query(
        `UPDATE service_requests
         SET status='CANCELLED',cancelled_at=NOW(),
             cancellation_reason='Исполнитель удалил профиль. Заказ закрыт автоматически.',
             updated_at=NOW()
         WHERE assigned_consultant_id=$1 AND client_id<>$1 AND deleted_at IS NULL`,
        [user.id]
      );
      await client.query(
        `UPDATE service_agreements
         SET status='CANCELLED',updated_at=NOW()
         WHERE consultant_id=$1 AND status IN ('DRAFT','PENDING_ACCEPTANCE','ACTIVE','COMPLETION_PENDING')`,
        [user.id]
      );
    }

    await client.query(
      'UPDATE consultation_bookings SET status=\'CANCELLED\',updated_at=NOW() WHERE client_id=$1 OR consultant_id=$1',
      [user.id]
    );
    await client.query(
      'UPDATE consultation_slots SET status=\'CANCELLED\',location=NULL WHERE consultant_id=$1',
      [user.id]
    );

    await client.query('DELETE FROM service_agreement_extensions WHERE requested_by=$1 OR responded_by=$1', [user.id]);

    // Remove membership and chamber communications; other professionals are detached from a deleted chamber.
    if (chamberIdList.length) {
      await client.query(
        `UPDATE consultant_profiles SET chamber_id=NULL,membership_status='NONE',membership_accepted_at=NULL,
           membership_certificate_document_id=NULL,updated_at=NOW()
         WHERE chamber_id=ANY($1::uuid[]) AND user_id<>$2`,
        [chamberIdList, user.id]
      );
    }
    await client.query(
      `DELETE FROM chamber_memberships
       WHERE consultant_id=$1 OR initiated_by=$1 OR decided_by=$1 OR chamber_id=ANY($2::uuid[])`,
      [user.id, chamberIdList]
    );
    await client.query(
      `DELETE FROM chamber_consultant_messages
       WHERE consultant_id=$1 OR sender_id=$1 OR chamber_id=ANY($2::uuid[])`,
      [user.id, chamberIdList]
    );
    await client.query(
      `DELETE FROM chamber_announcements
       WHERE author_id=$1 OR chamber_id=ANY($2::uuid[])`,
      [user.id, chamberIdList]
    );

    if (user.role === 'CHAMBER' && chamberIdList.length) {
      await client.query(
        `UPDATE chamber_inquiries
         SET subject='Профиль палаты удалён',
             message='Содержание обращения удалено после удаления профиля палаты.',
             chamber_response='Палата удалила профиль.',
             status='CLOSED',responded_by=NULL,responded_at=NOW(),updated_at=NOW()
         WHERE chamber_id=ANY($1::uuid[])`,
        [chamberIdList]
      );
    } else {
      await client.query('DELETE FROM chamber_inquiries WHERE client_id=$1', [user.id]);
    }

    if (chamberIdList.length) {
      await client.query(
        `UPDATE chambers
         SET name='Профиль палаты удалён',region='Не указано',phone=NULL,email=NULL,registry_number=NULL,
             registry_verified=FALSE,registry_source=NULL,registry_checked_at=NULL,
             complaint_review_days=NULL,complaint_review_basis=NULL,avatar_url=NULL,
             status='INACTIVE',deleted_at=NOW(),updated_at=NOW()
         WHERE id=ANY($1::uuid[])`,
        [chamberIdList]
      );
    }

    await client.query('DELETE FROM consultant_profiles WHERE user_id=$1', [user.id]);
    await client.query('UPDATE audit_logs SET actor_id=NULL WHERE actor_id=$1', [user.id]);

    const anonymizedPhone = 'del-' + user.id.replaceAll('-', '').slice(0, 24);
    const updated = await client.query(
      `UPDATE users
       SET full_name='Удалённый профиль',phone=$2,password_hash=$3,status='SUSPENDED',
           avatar_url=NULL,chamber_id=NULL,deleted_at=NOW(),updated_at=NOW()
       WHERE id=$1
       RETURNING id,role,deleted_at`,
      [user.id, anonymizedPhone, await bcrypt.hash(randomUUID(), 12)]
    );
    return {
      profile: updated.rows[0],
      storagePaths: [...storedFiles]
    };
  });

  if (deletion.error === 'ACCOUNT_ALREADY_DELETED') {
    return res.status(410).json({ error: deletion.error, message: 'Профиль уже удалён.' });
  }

  const cleanup = await Promise.allSettled(deletion.storagePaths.map((storagePath) => deleteStoredDocument(storagePath)));
  const cleanupErrors = cleanup.filter((item) => item.status === 'rejected').length;
  await audit(null, 'ACCOUNT_DELETED', 'USER', req.user.id, {
    role: deletion.profile.role,
    deletedAt: deletion.profile.deleted_at
  });

  res.json({
    message: 'Профиль удалён. Личные данные, документы, фотографии, переписки и данные аккаунта очищены. Для связей в истории сохранена только обезличенная отметка с датой и временем удаления.',
    deletedAt: deletion.profile.deleted_at,
    storageCleanupPending: cleanupErrors > 0
  });
}));

app.get('/api/admin/chambers/all', requireAuth, requireRole('ADMIN'), asyncRoute(async (_req, res) => {
  const result = await pool.query('SELECT * FROM chambers ORDER BY created_at DESC');
  res.json({ chambers: result.rows });
}));



app.post('/api/admin/chambers', requireAuth, requireRole('ADMIN'), asyncRoute(async (req, res) => {
  const data = chamberSchema.parse(req.body);
  const result = await pool.query(
    `INSERT INTO chambers(name, region, phone, email, registry_number, created_by)
     VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
    [data.name, data.region, data.phone ?? null, data.email ?? null, data.registryNumber ?? null, req.user.id]
  );
  await audit(req.user.id, 'CHAMBER_CREATED', 'CHAMBER', result.rows[0].id);
  res.status(201).json({ chamber: result.rows[0], message: 'Палата добавлена со статусом «ожидает проверки».' });
}));

app.post('/api/admin/chambers/:id/verify', requireAuth, requireRole('ADMIN'), asyncRoute(async (req, res) => {
  const source = typeof req.body?.registrySource === 'string' ? req.body.registrySource.trim() : '';
  if (source.length < 8 || source.length > 1000) {
    return res.status(400).json({ error: 'SOURCE_REQUIRED', message: 'Укажите официальный источник проверки реестра.' });
  }
  const result = await pool.query(
    `UPDATE chambers SET status = 'ACTIVE', registry_verified = TRUE,
       registry_source = $2, registry_checked_at = NOW(), updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    [req.params.id, source]
  );
  if (!result.rows[0]) return res.status(404).json({ error: 'NOT_FOUND', message: 'Палата не найдена.' });
  await audit(req.user.id, 'CHAMBER_REGISTRY_VERIFIED', 'CHAMBER', req.params.id);
  res.json({ chamber: result.rows[0] });
}));





/* Smart matching, appointments, case timeline and legal knowledge. */
app.get('/api/consultants/match', requireAuth, asyncRoute(async (req,res) => {
  const category=String(req.query.category||'').trim().slice(0,100), region=String(req.query.region||'').trim().slice(0,160);
  const format=String(req.query.format||'ANY').toUpperCase();
  const result=await pool.query(`SELECT u.id,u.full_name,u.phone,u.avatar_url,cp.region,cp.experience_years,cp.specialties,cp.bio,cp.office_address,cp.public_status,c.name AS chamber_name,
    COALESCE(rv.review_count,0)::int AS review_count,COALESCE(rv.average_rating,0)::numeric(4,2) AS average_rating,
    (CASE WHEN $1='' OR EXISTS(SELECT 1 FROM unnest(cp.specialties) sp WHERE sp ILIKE '%'||$1||'%') THEN 45 ELSE 0 END
     + CASE WHEN $2='' OR COALESCE(cp.region,'') ILIKE '%'||$2||'%' THEN 25 ELSE 0 END
     + CASE WHEN $3='ANY' OR $3='ONLINE' THEN 10 ELSE 0 END
     + LEAST(cp.experience_years,10)*2 + LEAST(COALESCE(rv.average_rating,0),10)*1.5)::numeric(5,1) AS match_score
    FROM consultant_profiles cp JOIN users u ON u.id=cp.user_id LEFT JOIN chambers c ON c.id=cp.chamber_id
    LEFT JOIN LATERAL (SELECT COUNT(*) AS review_count,AVG(rating) AS average_rating FROM service_reviews WHERE subject_id=u.id) rv ON TRUE
    WHERE u.status='ACTIVE' AND u.role IN ('CONSULTANT','ADVOCATE') ORDER BY match_score DESC,average_rating DESC,review_count DESC,u.full_name LIMIT 100`,
    [category,region,format]);
  res.json({consultants:result.rows,criteria:{category,region,format}});
}));

app.post('/api/consultants/me/availability', requireAuth, requireVerifiedConsultant, asyncRoute(async (req,res) => {
  const start=new Date(req.body?.startsAt), end=new Date(req.body?.endsAt), format=String(req.body?.serviceFormat||'ONLINE').toUpperCase();
  const location=typeof req.body?.location==='string'?req.body.location.trim().slice(0,300):null;
  if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||start<=new Date()||end<=start||end-start>4*60*60*1000||!['ONLINE','OFFLINE'].includes(format))
    return res.status(400).json({error:'INVALID_SLOT',message:'Укажите будущий интервал не более 4 часов и формат ONLINE или OFFLINE.'});
  const result=await pool.query(`INSERT INTO consultation_slots(consultant_id,starts_at,ends_at,service_format,location) VALUES($1,$2,$3,$4,$5) RETURNING *`,
    [req.user.id,start.toISOString(),end.toISOString(),format,location]);
  await audit(req.user.id,'CONSULTATION_SLOT_CREATED','CONSULTATION_SLOT',result.rows[0].id);
  res.status(201).json({slot:result.rows[0],message:'Время консультации опубликовано.'});
}));

app.get('/api/consultants/:id/availability', requireAuth, asyncRoute(async (req,res) => {
  const result=await pool.query(`SELECT s.id,s.consultant_id,s.starts_at,s.ends_at,s.service_format,s.location
    FROM consultation_slots s
    JOIN consultant_profiles cp ON cp.user_id=s.consultant_id AND cp.verification_status='VERIFIED'
    JOIN users u ON u.id=s.consultant_id AND u.status='ACTIVE'
    WHERE s.consultant_id=$1 AND s.status='OPEN' AND s.starts_at>NOW()
      AND cp.public_status <> 'UNAVAILABLE'
    ORDER BY s.starts_at LIMIT 100`,[req.params.id]);
  res.json({slots:result.rows});
}));

app.post('/api/consultations/book', requireAuth, requireRole('CLIENT'), asyncRoute(async (req,res) => {
  const slotId=String(req.body?.slotId||''), topic=String(req.body?.topic||'').trim().slice(0,500);
  if(!slotId||topic.length<5) return res.status(400).json({error:'INVALID_BOOKING',message:'Укажите время и тему консультации (не менее 5 символов).'});
  const booking=await inTransaction(async client=>{
    const slot=await client.query("SELECT * FROM consultation_slots WHERE id=$1 AND status='OPEN' AND starts_at>NOW() FOR UPDATE",[slotId]);
    if(!slot.rows[0]) return {error:'SLOT_UNAVAILABLE'};
    const inserted=await client.query(`INSERT INTO consultation_bookings(slot_id,client_id,consultant_id,topic) VALUES($1,$2,$3,$4) RETURNING *`,
      [slotId,req.user.id,slot.rows[0].consultant_id,topic]);
    await client.query("UPDATE consultation_slots SET status='BOOKED' WHERE id=$1",[slotId]);
    return {booking:inserted.rows[0]};
  });
  if(booking.error) return res.status(409).json({error:booking.error,message:'Это время уже занято. Выберите другой слот.'});
  await pool.query(`INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id) VALUES($1,'CONSULTATION_BOOKING','Новая запись на консультацию',$2,'CONSULTATION_BOOKING',$3)`,
    [booking.booking.consultant_id,topic,booking.booking.id]);
  await audit(req.user.id,'CONSULTATION_BOOKED','CONSULTATION_BOOKING',booking.booking.id);
  res.status(201).json({booking:booking.booking,message:'Запрос на консультацию отправлен специалисту.'});
}));

app.get('/api/consultations/mine', requireAuth, asyncRoute(async (req,res) => {
  if(!['CLIENT','CONSULTANT','ADVOCATE'].includes(req.user.role)) return res.status(403).json({error:'ROLE_FORBIDDEN'});
  const column=req.user.role==='CLIENT'?'b.client_id':'b.consultant_id';
  const result=await pool.query(`SELECT b.id,b.topic,b.status,b.created_at,b.client_id,b.consultant_id,
    cl.full_name AS client_name,cl.deleted_at AS client_deleted_at,
    co.full_name AS consultant_name,co.deleted_at AS consultant_deleted_at,
    s.starts_at,s.ends_at,s.service_format,s.location FROM consultation_bookings b JOIN consultation_slots s ON s.id=b.slot_id
    JOIN users cl ON cl.id=b.client_id JOIN users co ON co.id=b.consultant_id WHERE ${column}=$1 ORDER BY s.starts_at DESC LIMIT 200`,[req.user.id]);
  res.json({bookings:result.rows});
}));

app.patch('/api/consultations/:id/respond', requireAuth, requireRole('CONSULTANT','ADVOCATE'), asyncRoute(async (req,res) => {
  const decision=String(req.body?.decision||'').toUpperCase();
  if(!['CONFIRMED','CANCELLED'].includes(decision)) return res.status(400).json({error:'INVALID_DECISION'});
  const result=await inTransaction(async client=>{
    const found=await client.query('SELECT * FROM consultation_bookings WHERE id=$1 AND consultant_id=$2 FOR UPDATE',[req.params.id,req.user.id]);
    if(!found.rows[0]||found.rows[0].status!=='PENDING') return null;
    const updated=await client.query('UPDATE consultation_bookings SET status=$2,updated_at=NOW() WHERE id=$1 RETURNING *',[req.params.id,decision]);
    if(decision==='CANCELLED') await client.query("UPDATE consultation_slots SET status='OPEN' WHERE id=$1",[found.rows[0].slot_id]);
    return updated.rows[0];
  });
  if(!result) return res.status(404).json({error:'BOOKING_NOT_FOUND_OR_FINAL'});
  await pool.query(`INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id) VALUES($1,'CONSULTATION_DECISION',$2,$3,'CONSULTATION_BOOKING',$4)`,
    [result.client_id,decision==='CONFIRMED'?'Консультация подтверждена':'Консультация отменена',
     decision==='CONFIRMED'?'Специалист подтвердил выбранное время.':'Специалист отменил запись. Выберите другое время.',result.id]);
  res.json({booking:result,message:decision==='CONFIRMED'?'Запись подтверждена.':'Запись отменена.'});
}));

app.get('/api/knowledge/articles', requireAuth, asyncRoute(async (req,res) => {
  const category=String(req.query.category||'').trim().slice(0,100);
  const result=await pool.query(`SELECT slug,title,category,summary,source_url,verified_at,updated_at FROM knowledge_articles WHERE $1='' OR category=$1 ORDER BY category,title`,[category]);
  res.json({articles:result.rows});
}));
app.get('/api/knowledge/articles/:slug', requireAuth, asyncRoute(async (req,res) => {
  const result=await pool.query('SELECT slug,title,category,summary,content,source_url,verified_at,updated_at FROM knowledge_articles WHERE slug=$1',[req.params.slug]);
  if(!result.rows[0]) return res.status(404).json({error:'ARTICLE_NOT_FOUND'});
  res.json({article:result.rows[0]});
}));

app.get('/api/requests/:id/timeline', requireAuth, asyncRoute(async (req,res) => {
  const request=await pool.query(`SELECT r.client_id,r.assigned_consultant_id,cp.chamber_id FROM service_requests r
    LEFT JOIN consultant_profiles cp ON cp.user_id=r.assigned_consultant_id WHERE r.id=$1`,[req.params.id]);
  const r=request.rows[0], chamberAllowed=req.user.role==='CHAMBER'&&r?.chamber_id===req.user.chamber_id;
  if(!r||(![r.client_id,r.assigned_consultant_id].includes(req.user.id)&&!chamberAllowed&&req.user.role!=='ADMIN'))
    return res.status(403).json({error:'TIMELINE_FORBIDDEN'});
  const result=await pool.query(`SELECT e.id,e.event_type,e.title,e.details,e.created_at,u.full_name AS actor_name
    FROM service_case_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.request_id=$1 ORDER BY e.created_at ASC`,[req.params.id]);
  res.json({events:result.rows});
}));
app.post('/api/requests/:id/timeline', requireAuth, asyncRoute(async (req,res) => {
  const request=await pool.query('SELECT client_id,assigned_consultant_id FROM service_requests WHERE id=$1',[req.params.id]);
  const r=request.rows[0];
  if(!r||![r.client_id,r.assigned_consultant_id].includes(req.user.id)) return res.status(403).json({error:'TIMELINE_FORBIDDEN'});
  const title=String(req.body?.title||'').trim().slice(0,180), details=String(req.body?.details||'').trim().slice(0,2000);
  if(title.length<3) return res.status(400).json({error:'INVALID_EVENT',message:'Название события должно содержать не менее 3 символов.'});
  const result=await pool.query(`INSERT INTO service_case_events(request_id,actor_id,event_type,title,details) VALUES($1,$2,'NOTE',$3,$4) RETURNING *`,
    [req.params.id,req.user.id,title,details]);
  res.status(201).json({event:result.rows[0]});
}));

app.get('/api/assistant/conversations', requireAuth, asyncRoute(async (req,res) => {
  const result=await pool.query(
    'SELECT id,title,created_at,updated_at FROM ai_conversations WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 50',
    [req.user.id]
  );
  res.json({conversations:result.rows});
}));

app.get('/api/assistant/conversations/:id', requireAuth, asyncRoute(async (req,res) => {
  const conversation=await pool.query(
    'SELECT id,title,created_at,updated_at FROM ai_conversations WHERE id=$1 AND user_id=$2',
    [req.params.id,req.user.id]
  );
  if(!conversation.rows[0]) return res.status(404).json({error:'AI_CONVERSATION_NOT_FOUND'});
  const messages=await pool.query(
    'SELECT id,role,content,citations,created_at FROM ai_messages WHERE conversation_id=$1 ORDER BY created_at ASC LIMIT 200',
    [req.params.id]
  );
  res.json({conversation:conversation.rows[0],messages:messages.rows});
}));

app.post('/api/assistant/chat', requireAuth, helperLimiter, asyncRoute(async (req,res) => {
  const message=typeof req.body?.message==='string'?req.body.message.trim():'';
  const conversationId=typeof req.body?.conversationId==='string'?req.body.conversationId:null;
  if(message.length<3 || message.length>8000) {
    return res.status(400).json({error:'INVALID_HELPER_MESSAGE',message:'Сообщение должно содержать от 3 до 8000 символов.'});
  }

  let conversation;
  let createdNew = false;
  if(conversationId) {
    const found=await pool.query(
      'SELECT id,title FROM ai_conversations WHERE id=$1 AND user_id=$2',
      [conversationId,req.user.id]
    );
    conversation=found.rows[0];
    if(!conversation) return res.status(404).json({error:'HELPER_CONVERSATION_NOT_FOUND'});
  } else {
    const created=await pool.query(
      'INSERT INTO ai_conversations(user_id,title) VALUES($1,$2) RETURNING id,title',
      [req.user.id,message.replace(/\s+/g,' ').slice(0,180)]
    );
    conversation=created.rows[0];
    createdNew = true;
  }

  try {
    const initialAnswer = buildFreeHelperAnswer(message);
    const searchWords = message.split(/\s+/).filter((word) => word.length > 4).slice(0,2);
    const knowledge = await pool.query(
      `SELECT title,summary,source_url,verified_at FROM knowledge_articles
       WHERE category ILIKE $1 OR title ILIKE $2 OR summary ILIKE $2
       ORDER BY verified_at DESC NULLS LAST, updated_at DESC LIMIT 3`,
      ['%' + initialAnswer.category + '%', '%' + searchWords.join('%') + '%']
    ).catch(() => ({ rows: [] }));
    const generated = buildFreeHelperAnswer(message, knowledge.rows || []);
    const citations = (knowledge.rows || [])
      .filter((item) => typeof item.source_url === 'string' && item.source_url.startsWith('https://'))
      .map((item) => ({title:item.title,url:item.source_url}))
      .slice(0,5);
    const insertedUser=await pool.query(
      "INSERT INTO ai_messages(conversation_id,role,content) VALUES($1,'USER',$2) RETURNING id,role,content,created_at",
      [conversation.id,message]
    );
    const insertedAssistant=await pool.query(
      "INSERT INTO ai_messages(conversation_id,role,content,model,citations) VALUES($1,'ASSISTANT',$2,'FREE_HELPER',$3::jsonb) RETURNING id,role,content,created_at,model,citations",
      [conversation.id,generated.answer,JSON.stringify(citations)]
    );
    await pool.query('UPDATE ai_conversations SET updated_at=NOW() WHERE id=$1',[conversation.id]);
    await audit(req.user.id,'FREE_LEGAL_HELPER_RESPONSE','AI_CONVERSATION',conversation.id,{category:generated.category});
    res.json({
      conversationId:conversation.id,
      title:conversation.title,
      category:generated.category,
      userMessage:insertedUser.rows[0],
      assistantMessage:insertedAssistant.rows[0],
      disclaimer:'Бесплатный помощник предоставляет автоматизированную справочную информацию. Это не юридическое заключение и не заменяет консультацию квалифицированного специалиста.'
    });
  } catch(error) {
    if(createdNew) {
      await pool.query('DELETE FROM ai_conversations WHERE id=$1 AND user_id=$2',[conversation.id,req.user.id]).catch(() => {});
    }
    throw error;
  }
}));
app.delete('/api/assistant/conversations/:id', requireAuth, asyncRoute(async (req,res) => {
  const result=await pool.query('DELETE FROM ai_conversations WHERE id=$1 AND user_id=$2 RETURNING id',[req.params.id,req.user.id]);
  if(!result.rows[0]) return res.status(404).json({error:'AI_CONVERSATION_NOT_FOUND'});
  res.json({message:'История консультации удалена.'});
}));

app.post('/api/push-tokens', requireAuth, asyncRoute(async (req,res) => {
  const token=typeof req.body?.token==='string'?req.body.token.trim():'';
  const platform=String(req.body?.platform||'ANDROID').toUpperCase();
  if(token.length<40 || token.length>4096 || !['ANDROID','IOS','WEB'].includes(platform)) {
    return res.status(400).json({error:'INVALID_PUSH_TOKEN',message:'Токен устройства или платформа указаны неверно.'});
  }
  await pool.query(
    `INSERT INTO push_tokens(user_id,token,platform,last_seen_at)
     VALUES($1,$2,$3,NOW())
     ON CONFLICT(token) DO UPDATE SET user_id=EXCLUDED.user_id,platform=EXCLUDED.platform,last_seen_at=NOW()`,
    [req.user.id,token,platform]
  );
  res.json({registered:true,message:'Устройство зарегистрировано для уведомлений.'});
}));

app.delete('/api/push-tokens', requireAuth, asyncRoute(async (req,res) => {
  const token=typeof req.body?.token==='string'?req.body.token.trim():'';
  if(!token) return res.status(400).json({error:'TOKEN_REQUIRED'});
  await pool.query('DELETE FROM push_tokens WHERE token=$1 AND user_id=$2',[token,req.user.id]);
  res.json({removed:true});
}));

app.post('/api/payments/requests/:id/checkout', requireAuth, requireRole('CLIENT'), asyncRoute(async (req,res) => {
  if(!freedomPayEnabled()) {
    return res.status(503).json({error:'PAYMENTS_NOT_CONFIGURED',message:'Интернет-эквайринг пока не активирован. Торговый аккаунт должен быть подключён и настроен его законным владельцем.'});
  }
  const found=await pool.query(
    `SELECT r.id AS request_id,r.client_id,r.assigned_consultant_id,
            a.id AS agreement_id,a.amount,a.currency,a.payment_timing,a.status AS agreement_status
     FROM service_requests r
     JOIN service_agreements a ON a.request_id=r.id
     WHERE r.id=$1 AND r.client_id=$2`,
    [req.params.id,req.user.id]
  );
  const item=found.rows[0];
  if(!item) return res.status(404).json({error:'AGREEMENT_NOT_FOUND'});
  if(!item.assigned_consultant_id || !['ACTIVE','COMPLETION_PENDING','COMPLETED'].includes(item.agreement_status)) {
    return res.status(409).json({error:'AGREEMENT_NOT_PAYABLE',message:'Сначала стороны должны согласовать договор и условия услуги.'});
  }
  if(item.payment_timing==='AFTER' && !['COMPLETION_PENDING','COMPLETED'].includes(item.agreement_status)) {
    return res.status(409).json({error:'PAYMENT_TIMING_NOT_REACHED',message:'По договору оплата предусмотрена после завершения услуги.'});
  }
  if(item.payment_timing==='MILESTONE') {
    return res.status(409).json({error:'MILESTONE_PAYMENT_UNAVAILABLE',message:'Для поэтапной оплаты сначала согласуйте отдельный платёжный этап.'});
  }
  const paid=await pool.query(
    "SELECT id,status,amount,currency FROM service_payments WHERE request_id=$1 AND status='SUCCEEDED' ORDER BY created_at DESC LIMIT 1",
    [item.request_id]
  );
  if(paid.rows[0]) return res.status(409).json({error:'ALREADY_PAID',payment:paid.rows[0],message:'По этой заявке уже есть подтверждённый платёж.'});

  const pending=await pool.query(
    "SELECT id,checkout_url,amount,currency FROM service_payments WHERE request_id=$1 AND status='PENDING' AND checkout_url IS NOT NULL ORDER BY created_at DESC LIMIT 1",
    [item.request_id]
  );
  if(pending.rows[0]) {
    return res.json({paymentId:pending.rows[0].id,checkoutUrl:pending.rows[0].checkout_url,amount:pending.rows[0].amount,currency:pending.rows[0].currency});
  }

  const orderId=createProviderOrderId();
  const inserted=await pool.query(
    `INSERT INTO service_payments(request_id,agreement_id,client_id,professional_id,provider_order_id,amount,currency)
     VALUES($1,$2,$3,$4,$5,$6,'KZT') RETURNING id`,
    [item.request_id,item.agreement_id,item.client_id,item.assigned_consultant_id,orderId,item.amount]
  );
  try {
    const checkout=await createFreedomPayCheckout({
      orderId,
      amount:item.amount,
      description:'Оплата юридической услуги по заявке '+item.request_id
    });
    await pool.query(
      `UPDATE service_payments SET provider_payment_id=$2,checkout_url=$3,provider_result=$4,updated_at=NOW()
       WHERE id=$1`,
      [inserted.rows[0].id,checkout.providerPaymentId,checkout.checkoutUrl,JSON.stringify({created:true})]
    );
    await audit(req.user.id,'SERVICE_PAYMENT_CHECKOUT_CREATED','SERVICE_PAYMENT',inserted.rows[0].id,{amount:item.amount,currency:'KZT'});
    res.status(201).json({paymentId:inserted.rows[0].id,checkoutUrl:checkout.checkoutUrl,amount:item.amount,currency:'KZT',message:'Перейдите на защищённую страницу провайдера для оплаты.'});
  } catch(error) {
    await pool.query("UPDATE service_payments SET status='FAILED',provider_result=$2,updated_at=NOW() WHERE id=$1",
      [inserted.rows[0].id,JSON.stringify({error:String(error.message||error).slice(0,500)})]);
    throw error;
  }
}));

app.get('/api/payments/requests/:id', requireAuth, asyncRoute(async (req,res) => {
  const relation=await pool.query('SELECT client_id,assigned_consultant_id FROM service_requests WHERE id=$1',[req.params.id]);
  const request=relation.rows[0];
  if(!request || ![request.client_id,request.assigned_consultant_id].includes(req.user.id)) {
    return res.status(404).json({error:'PAYMENT_NOT_FOUND'});
  }

  const pending=await pool.query(
    "SELECT id,provider_order_id,amount,currency,status FROM service_payments WHERE request_id=$1 AND status IN ('PENDING','SUCCEEDED','PARTIALLY_REFUNDED') ORDER BY created_at DESC LIMIT 3",
    [req.params.id]
  );
  if(freedomPayEnabled()) {
    for(const payment of pending.rows) {
      try {
        const provider=await getFreedomPayPaymentStatus(payment.provider_order_id);
        if(!provider || provider.orderId!==payment.provider_order_id ||
           provider.amount===null || Math.abs(provider.amount-Number(payment.amount))>0.009 ||
           provider.currency!==payment.currency) continue;

        const clearing=Number(provider.clearingAmount ?? 0);
        const netCaptured=clearing+Number(provider.refundAmount || 0);
        let newStatus=payment.status;
        const refund=Number(provider.refundAmount || 0);
        const revoked=Number(provider.revokedAmount || 0);
        if(provider.paymentStatus==='error' && payment.status==='PENDING') newStatus='FAILED';
        else if(provider.paymentStatus==='success' && provider.captured) {
          if(refund<=-Number(payment.amount)+0.009) newStatus='REFUNDED';
          else if(refund<0) newStatus='PARTIALLY_REFUNDED';
          else if(netCaptured>=Number(payment.amount)-0.009) newStatus='SUCCEEDED';
          else if(revoked<0) newStatus='PENDING';
        }
        if(newStatus!==payment.status || provider.paymentStatus==='success') {
          const updated=await pool.query(
            `UPDATE service_payments
             SET status=$2,provider_payment_id=COALESCE($3,provider_payment_id),
                 provider_status=$4,clearing_amount=$5,refund_amount=$6,
                 provider_result=$7,paid_at=CASE WHEN $2 IN ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED') THEN COALESCE(paid_at,NOW()) ELSE paid_at END,
                 updated_at=NOW()
             WHERE id=$1 AND status IN ('PENDING','SUCCEEDED','PARTIALLY_REFUNDED')
             RETURNING id,request_id,client_id,professional_id,status`,
            [payment.id,newStatus,provider.paymentId,provider.paymentStatus,clearing,
             refund,JSON.stringify({
               orderId:provider.orderId,paymentId:provider.paymentId,paymentStatus:provider.paymentStatus,
               captured:provider.captured,amount:provider.amount,currency:provider.currency,
               clearingAmount:provider.clearingAmount,refundAmount:provider.refundAmount,
               revokedAmount:provider.revokedAmount,testingMode:provider.testingMode
             })]
          );
          if(updated.rows[0] && newStatus!==payment.status) {
            const title=newStatus==='SUCCEEDED'?'Оплата подтверждена':
              newStatus==='REFUNDED'?'Платёж возвращён':
              newStatus==='PARTIALLY_REFUNDED'?'Частичный возврат':'Платёж не прошёл';
            const note=newStatus==='SUCCEEDED'?'Средства успешно списаны и подтверждены Freedom Pay.':
              newStatus==='REFUNDED'?'Провайдер подтвердил возврат платежа.':
              newStatus==='PARTIALLY_REFUNDED'?'Провайдер подтвердил частичный возврат.':
              'Провайдер сообщил, что платёж не завершён.';
            for(const userId of [updated.rows[0].client_id,updated.rows[0].professional_id]) {
              await pool.query(
                `INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id)
                 VALUES($1,'SERVICE_PAYMENT_STATUS',$2,$3,'SERVICE_REQUEST',$4)`,
                [userId,title,note,updated.rows[0].request_id]
              );
            }
            await audit(null,'SERVICE_PAYMENT_STATUS_RECONCILED','SERVICE_PAYMENT',payment.id,{status:newStatus});
          }
        }
      } catch(error) {
        console.error('Freedom Pay status reconciliation failed:',error.message);
      }
    }
  }

  const result=await pool.query(
    `SELECT id,amount,currency,status,provider_payment_id,provider_status,
            clearing_amount,refund_amount,created_at,paid_at
     FROM service_payments WHERE request_id=$1 ORDER BY created_at DESC LIMIT 10`,
    [req.params.id]
  );
  res.json({payments:result.rows});
}));

app.post('/api/payments/freedompay/result', asyncRoute(async (req,res) => {
  const body=req.body || {};
  if(!verifyFreedomPaySignature('result',body)) {
    return res.status(403).type('application/xml').send(paymentResultXml('rejected'));
  }
  const orderId=String(body.pg_order_id||'');
  const amount=Number(body.pg_amount);
  const currency=String(body.pg_currency||'').toUpperCase();
  const result=String(body.pg_result||'');
  const payment=await pool.query(
    'SELECT id,amount,currency,status,client_id,professional_id FROM service_payments WHERE provider_order_id=$1',
    [orderId]
  );
  const item=payment.rows[0];
  if(!item) return res.status(404).type('application/xml').send(paymentResultXml('rejected'));
  if(!Number.isFinite(amount) || Math.abs(Number(item.amount)-amount)>0.009 || item.currency!==currency) {
    return res.status(403).type('application/xml').send(paymentResultXml('rejected'));
  }
  if(item.status!=='PENDING') return res.type('application/xml').send(paymentResultXml('ok'));

  const captured=String(body.pg_captured||'')==='1';
  const status=result==='0'?'FAILED':result==='1'&&captured?'SUCCEEDED':'PENDING';
  const providerStatus=result==='0'?'error':result==='1'&&captured?'success':result==='1'?'process':'waiting';
  const safeProviderResult={
    orderId,paymentId:body.pg_payment_id||null,amount,currency,result,
    captured,paidAt:body.pg_payment_date||null,paymentMethod:body.pg_payment_method||null,
    testingMode:String(body.pg_testing_mode||'')==='1'
  };
  const updated=await pool.query(
    `UPDATE service_payments
     SET status=$2,provider_payment_id=COALESCE($3,provider_payment_id),
         provider_status=$4,clearing_amount=CASE WHEN $5 THEN $6 ELSE clearing_amount END,
         refund_amount=COALESCE(refund_amount,0),provider_result=$7,
         paid_at=CASE WHEN $2='SUCCEEDED' THEN NOW() ELSE paid_at END,
         updated_at=NOW()
     WHERE id=$1 AND status='PENDING'
     RETURNING id,request_id,client_id,professional_id,status`,
    [item.id,status,body.pg_payment_id||null,providerStatus,captured,captured?amount:null,JSON.stringify(safeProviderResult)]
  );
  if(updated.rows[0] && status==='SUCCEEDED') {
    const note='Списание средств подтверждено платёжным провайдером.';
    for(const userId of [updated.rows[0].client_id,updated.rows[0].professional_id]) {
      await pool.query(
        `INSERT INTO app_notifications(user_id,type,title,body,entity_type,entity_id)
         VALUES($1,'SERVICE_PAYMENT_SUCCEEDED','Оплата подтверждена',$2,'SERVICE_REQUEST',$3)`,
        [userId,note,updated.rows[0].request_id]
      );
    }
    await audit(null,'SERVICE_PAYMENT_SUCCEEDED','SERVICE_PAYMENT',item.id,{providerPaymentId:body.pg_payment_id||null});
  } else if(updated.rows[0] && status==='FAILED') {
    await audit(null,'SERVICE_PAYMENT_FAILED','SERVICE_PAYMENT',item.id,{providerPaymentId:body.pg_payment_id||null});
  }
  res.type('application/xml').send(paymentResultXml('ok'));
}));

app.get('/api/payments/freedompay/return', (req,res) => {
  const success=String(req.query.status||'')==='success';
  res.type('html').send(`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Заң Қызметі</title><body style="font:16px Arial;background:#f4f7fc;color:#0d2b5b;padding:32px"><h2>${success?'Возврат со страницы оплаты':'Платёж не завершён'}</h2><p>${success?'Проверьте статус оплаты в приложении. Окончательное подтверждение приходит от платёжного провайдера.':'Платёж не подтверждён. Вы можете вернуться в приложение и проверить статус.'}</p></body></html>`);
});

app.post('/api/assistant/triage', requireAuth, asyncRoute(async (req,res) => {
  const question=String(req.body?.question||'').trim().slice(0,3000);
  if(question.length<10) return res.status(400).json({error:'QUESTION_TOO_SHORT',message:'Опишите ситуацию подробнее (от 10 символов).'});
  const text=question.toLowerCase(), categories=[
    {name:'Семейное право',keys:['развод','алименты','ребен','брак','опека']},
    {name:'Трудовое право',keys:['работ','увольнен','зарплат','трудов']},
    {name:'Гражданские споры',keys:['долг','договор','ущерб','деньг','займ']},
    {name:'Жилищные вопросы',keys:['квартир','жиль','ипотек','аренд']},
    {name:'Административные вопросы',keys:['штраф','полици','госорган','административ']},
    {name:'Судебное производство',keys:['суд','иск','апелляц','исполнитель','пристав']}
  ];
  const match=categories.find(c=>c.keys.some(k=>text.includes(k)));
  res.json({category:match?.name||'Общая юридическая консультация',
    checklist:['Запишите последовательность событий и важные даты.','Соберите договоры, уведомления, решения и переписку по вопросу.',
      'Отметьте ближайшие процессуальные или договорные сроки.','Не передавайте третьим лицам пароли, SMS-коды и доступ к банковским приложениям.'],
    next_step:'Разместите заявку в приложении и приложите только необходимые документы после выбора специалиста.',
    disclaimer:'Это автоматическая предварительная сортировка по ключевым словам, а не искусственный интеллект и не юридическое заключение. Проверьте сроки и нормы с квалифицированным специалистом.'});
}));

app.post('/api/admin/chamber-users', requireAuth, requireRole('ADMIN'), asyncRoute(async (req, res) => {
  const fullName = String(req.body?.fullName || '').trim();
  const phone = String(req.body?.phone || '').trim();
  const password = String(req.body?.password || '');
  const chamberId = String(req.body?.chamberId || '');
  if (fullName.length < 2 || fullName.length > 180 || phone.length < 7 || password.length < 10 || password.length > 100) {
    return res.status(400).json({ error: 'INVALID_INPUT', message: 'Проверьте имя, телефон и пароль (не менее 10 символов).' });
  }
  const chamber = await pool.query(
    "SELECT id FROM chambers WHERE id = $1 AND status = 'ACTIVE' AND registry_verified = TRUE",
    [chamberId]
  );
  if (!chamber.rows[0]) return res.status(400).json({ error: 'CHAMBER_NOT_FOUND' });
  const hash = await bcrypt.hash(password, 12);
  const result = await pool.query(
    `INSERT INTO users(full_name, phone, password_hash, role, chamber_id)
     VALUES($1,$2,$3,'CHAMBER',$4) RETURNING id, full_name, phone, role, chamber_id`,
    [fullName, phone, hash, chamberId]
  );
  await audit(req.user.id, 'CHAMBER_ACCOUNT_CREATED', 'USER', result.rows[0].id, { chamberId });
  res.status(201).json({ user: result.rows[0] });
}));

app.get('/api/admin/complaints', requireAuth, requireRole('ADMIN'), asyncRoute(async (_req, res) => {
  const result = await pool.query(
    `SELECT c.id, c.subject, c.status, c.created_at, ch.name AS chamber_name,
            client.full_name AS client_name, consultant.full_name AS consultant_name
     FROM complaints c
     JOIN chambers ch ON ch.id = c.chamber_id
     JOIN users client ON client.id = c.client_id
     JOIN users consultant ON consultant.id = c.respondent_consultant_id
     ORDER BY c.created_at DESC LIMIT 500`
  );
  res.json({ complaints: result.rows });
}));

app.get('/api/admin/audit', requireAuth, requireRole('ADMIN'), asyncRoute(async (_req, res) => {
  const result = await pool.query(
    'SELECT id, actor_id, action, entity_type, entity_id, metadata, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 200'
  );
  res.json({ events: result.rows });
}));

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
app.get('/', (_req, res) => res.redirect('/admin/'));
app.use('/admin', express.static(path.join(serverDirectory, '../public'), { index: 'admin.html' }));

app.use((req, res) => res.status(404).json({ error: 'ROUTE_NOT_FOUND', message: 'Метод или адрес API не найден.' }));

app.use((error, _req, res, _next) => {
  if (error?.name === 'ZodError') {
    return res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Проверьте заполнение полей.',
      details: error.issues.map((item) => ({ field: item.path.join('.'), message: item.message }))
    });
  }
  if (error?.code === '23505') return res.status(409).json({ error: 'DUPLICATE', message: 'Запись с такими данными уже существует.' });
  if (error?.code === '23503') return res.status(400).json({ error: 'INVALID_REFERENCE', message: 'Указанный объект не найден.' });
  if (Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode < 600) return res.status(error.statusCode).json({ error: 'REQUEST_FAILED', message: error.message });
  console.error('API error:', error?.message || error);
  return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера.' });
});

export default app;

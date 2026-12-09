-- 014: consultation scheduling, case timeline, knowledge base and richer reviews.
CREATE TABLE IF NOT EXISTS consultation_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consultant_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  service_format VARCHAR(12) NOT NULL DEFAULT 'ONLINE' CHECK (service_format IN ('ONLINE','OFFLINE')),
  location VARCHAR(300),
  status VARCHAR(12) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','BOOKED','CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at > starts_at),
  UNIQUE (consultant_id, starts_at)
);
CREATE INDEX IF NOT EXISTS consultation_slots_public_idx
  ON consultation_slots(consultant_id, starts_at) WHERE status='OPEN';

CREATE TABLE IF NOT EXISTS consultation_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slot_id UUID NOT NULL UNIQUE REFERENCES consultation_slots(id),
  client_id UUID NOT NULL REFERENCES users(id),
  consultant_id UUID NOT NULL REFERENCES users(id),
  topic VARCHAR(500) NOT NULL,
  status VARCHAR(14) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','CONFIRMED','CANCELLED','COMPLETED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS consultation_bookings_client_idx
  ON consultation_bookings(client_id, created_at DESC);
CREATE INDEX IF NOT EXISTS consultation_bookings_consultant_idx
  ON consultation_bookings(consultant_id, created_at DESC) 
  WHERE status IN ('PENDING','CONFIRMED');

CREATE TABLE IF NOT EXISTS service_case_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  event_type VARCHAR(40) NOT NULL,
  title VARCHAR(180) NOT NULL,
  details VARCHAR(2000) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS service_case_events_request_idx
  ON service_case_events(request_id, created_at);

CREATE TABLE IF NOT EXISTS knowledge_articles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(120) NOT NULL UNIQUE,
  title VARCHAR(220) NOT NULL,
  category VARCHAR(100) NOT NULL,
  summary VARCHAR(500) NOT NULL,
  content TEXT NOT NULL,
  source_url TEXT NOT NULL,
  verified_at DATE NOT NULL DEFAULT CURRENT_DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS knowledge_articles_category_idx
  ON knowledge_articles(category, updated_at DESC);

ALTER TABLE service_reviews
  ADD COLUMN IF NOT EXISTS quality_score SMALLINT CHECK (quality_score BETWEEN 0 AND 10),
  ADD COLUMN IF NOT EXISTS deadline_score SMALLINT CHECK (deadline_score BETWEEN 0 AND 10),
  ADD COLUMN IF NOT EXISTS communication_score SMALLINT CHECK (communication_score BETWEEN 0 AND 10),
  ADD COLUMN IF NOT EXISTS result_score SMALLINT CHECK (result_score BETWEEN 0 AND 10);

INSERT INTO knowledge_articles(slug,title,category,summary,content,source_url) VALUES
('how-to-choose-lawyer','Как выбрать юридического консультанта','Выбор специалиста',
 'Проверьте специализацию, опыт, условия договора и порядок связи до оплаты.',
 'Сформулируйте задачу и ожидаемый результат. Сравните несколько предложений. Изучите публичный профиль, специализацию, опыт, оценки и подтверждённые документы. До начала работы согласуйте стоимость, сроки, объём услуги, порядок обмена документами и условия возврата оплаты. Закрепите договорённости письменно. Не передавайте пароли, коды подтверждения и доступ к банковским приложениям.',
 'https://adilet.zan.kz/'),
('before-consultation','Как подготовиться к консультации','Подготовка',
 'Соберите хронологию событий и документы, относящиеся к вопросу.',
 'Перед консультацией запишите даты и участников событий, сформулируйте главный вопрос и желаемый результат. Подготовьте копии документов и переписки. Отметьте сроки, указанные в судебных или государственных документах. Передавайте персональные документы только выбранному специалисту и через защищённые каналы приложения.',
 'https://egov.kz/'),
('service-agreement','Что проверить в договоре на юридическую услугу','Договор',
 'В договоре должны быть понятны предмет, стоимость, сроки и ответственность сторон.',
 'Проверьте, кто оказывает услугу, что именно входит в работу, какие действия и документы ожидаются, какова стоимость и порядок оплаты, когда услуга считается выполненной, как стороны согласуют дополнительные расходы и как разрешают разногласия. Сохраните подписанный экземпляр и подтверждения платежей.',
 'https://adilet.zan.kz/'),
('complaint-process','Как подать обращение по качеству юридической услуги','Защита клиента',
 'Сначала соберите договор, переписку и подтверждения оплаты или передачи документов.',
 'Опишите конкретные обстоятельства: что было согласовано, что произошло, какие сроки нарушены и какой результат вы просите. Приложите относящиеся к делу документы. Поступление жалобы само по себе не означает установленное нарушение: вывод должен делаться после рассмотрения объяснений и доказательств компетентным органом.',
 'https://eotinish.kz/'),
('official-law-sources','Где проверять действующие нормы законодательства РК','Источники права',
 'Проверяйте редакцию нормы, дату вступления в силу и историю изменений на официальных ресурсах.',
 'Для проверки законодательства используйте официальную информационно-правовую систему «Әділет». Для электронных государственных услуг и справочной информации используйте eGov. Сохраняйте ссылку на конкретный акт и проверяйте редакцию на дату, которая имеет значение для вашего вопроса. Информационные статьи приложения не заменяют изучение полного текста нормативного акта.',
 'https://adilet.zan.kz/')
ON CONFLICT (slug) DO NOTHING;

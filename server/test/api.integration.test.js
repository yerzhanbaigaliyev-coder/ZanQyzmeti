import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import app from '../src/app.js';
import { pool } from '../src/db.js';
import { config } from '../src/config.js';

let server;
let baseUrl;

async function api(path, method = 'GET', body = undefined, token = undefined) {
  const response = await fetch(baseUrl + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: 'Bearer ' + token } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const payload = await response.json();
  return { status: response.status, body: payload };
}

async function rawApi(path, token = undefined) {
  const response = await fetch(baseUrl + path, {
    headers: token ? { Authorization: 'Bearer ' + token } : {}
  });
  return {
    status: response.status,
    contentType: response.headers.get('content-type') || '',
    disposition: response.headers.get('content-disposition') || '',
    text: await response.text()
  };
}

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('client-to-consultant workflow routes a complaint to the assigned chamber', { timeout: 30000 }, async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;

  const suffix = String(Date.now()).slice(-8);
  const password = 'Very-safe-test-password-123';

  const clientRegistration = await api('/api/auth/register', 'POST', {
    fullName: 'CI Test Client',
    phone: '+7701' + suffix,
    password,
    role: 'CLIENT'
  });
  assert.equal(clientRegistration.status, 201);
  const clientToken = clientRegistration.body.token;
  const clientId = clientRegistration.body.user.id;

  const consultantRegistration = await api('/api/auth/register', 'POST', {
    fullName: 'CI Test Consultant',
    phone: '+7702' + suffix,
    password,
    role: 'CONSULTANT'
  });
  assert.equal(consultantRegistration.status, 201);
  const consultantId = consultantRegistration.body.user.id;
  const consultantToken = consultantRegistration.body.token;
  const initialConsultantMe = await api('/api/auth/me', 'GET', undefined, consultantToken);
  assert.equal(initialConsultantMe.status, 200);

  // Client-uploaded profile records must never be exposed through public profile links.
  const privateDocument = await pool.query(
    `INSERT INTO profile_documents(owner_type,owner_id,uploaded_by,document_name,mime_type,storage_path,size_bytes,visibility)
     VALUES('CLIENT',$1,$1,'CI private document','application/pdf',$2,100,'PRIVATE')
     RETURNING id`,
    [clientId, 'client/' + clientId + '/ci-private.pdf']
  );
  const privateDocumentId = privateDocument.rows[0].id;
  const publicClientDocuments = await api('/api/profiles/' + clientId + '/documents');
  assert.equal(publicClientDocuments.status, 200);
  assert.ok(!publicClientDocuments.body.documents.some((doc) => doc.id === privateDocumentId));
  const otherUserDocumentAccess = await api('/api/profile-documents/' + privateDocumentId + '/url', 'GET', undefined, consultantToken);
  assert.equal(otherUserDocumentAccess.status, 404);
  const ownerDocumentAccess = await api('/api/profile-documents/' + privateDocumentId + '/url', 'GET', undefined, clientToken);
  assert.equal(ownerDocumentAccess.status, 503, 'the owner is authorized; CI has no external storage credentials');

  // Regression: profileSchema must retain public profile fields instead of stripping them.
  const publicProfileUpdate = await api('/api/consultants/me', 'PUT', {
    city: 'Астана',
    officeAddress: 'г. Астана, пр. Мәңгілік Ел, 10',
    serviceIdNumber: 'TEST-ID-2026',
    publicStatus: 'BUSY'
  }, consultantToken);
  assert.equal(publicProfileUpdate.status, 200);
  assert.equal(publicProfileUpdate.body.profile.office_address, 'г. Астана, пр. Мәңгілік Ел, 10');
  assert.equal(publicProfileUpdate.body.profile.service_id_number, 'TEST-ID-2026');
  assert.equal(publicProfileUpdate.body.profile.public_status, 'BUSY');
  assert.equal(publicProfileUpdate.body.profile.city, 'Астана');

  const publicDirectory = await api('/api/consultants');
  assert.equal(publicDirectory.status, 200);
  const publicCard = publicDirectory.body.consultants.find((item) => item.id === consultantId);
  assert.ok(publicCard, 'updated consultant must appear in public directory');
  assert.equal(publicCard.office_address, 'г. Астана, пр. Мәңгілік Ел, 10');
  assert.equal(publicCard.service_id_number, 'TEST-ID-2026');
  assert.equal(publicCard.public_status, 'BUSY');
  assert.equal(publicCard.city, 'Астана');
  assert.equal(publicCard.verification_status, 'PENDING');

  // Ranking endpoint is grouped by legal practice area and is available even when no verified professional has enough data yet.
  const emptyCivilRanking = await api('/api/rankings/professionals?category=CIVIL', 'GET', undefined, clientToken);
  assert.equal(emptyCivilRanking.status, 200);
  assert.equal(emptyCivilRanking.body.category.id, 'CIVIL');
  assert.ok(Array.isArray(emptyCivilRanking.body.categories));
  assert.ok(Array.isArray(emptyCivilRanking.body.rankings));
  assert.equal(emptyCivilRanking.body.rankings.length, 0);
  assert.ok(emptyCivilRanking.body.methodology.weights.some((item) => item.key === 'discipline'));

  const invalidRankingCategory = await api('/api/rankings/professionals?category=UNKNOWN', 'GET', undefined, clientToken);
  assert.equal(invalidRankingCategory.status, 400);
  assert.equal(invalidRankingCategory.body.error, 'INVALID_RANKING_CATEGORY');

  // A client can start a private conversation from the professional directory.
  const openedDirectChat = await api('/api/direct-chats', 'POST', { consultantId }, clientToken);
  assert.equal(openedDirectChat.status, 201);
  const directChatId = openedDirectChat.body.conversation.id;
  assert.equal(openedDirectChat.body.conversation.other_user_id, consultantId);

  const sentDirectMessage = await api('/api/direct-chats/' + directChatId + '/messages', 'POST', {
    body: 'Здравствуйте, хочу уточнить условия консультации.'
  }, clientToken);
  assert.equal(sentDirectMessage.status, 201);
  assert.equal(sentDirectMessage.body.message.sender_id, clientId);

  const unreadBeforeOpen = await api('/api/messages/unread-count', 'GET', undefined, consultantToken);
  assert.equal(unreadBeforeOpen.status, 200);
  assert.equal(unreadBeforeOpen.body.direct_messages_count, 1);

  const consultantInbox = await api('/api/direct-chats', 'GET', undefined, consultantToken);
  assert.equal(consultantInbox.status, 200);
  assert.ok(consultantInbox.body.conversations.some((item) => item.id === directChatId && item.unread_count === 1));

  const consultantReadMessages = await api('/api/direct-chats/' + directChatId + '/messages', 'GET', undefined, consultantToken);
  assert.equal(consultantReadMessages.status, 200);
  assert.equal(consultantReadMessages.body.messages.length, 1);
  assert.ok(consultantReadMessages.body.messages[0].read_at, 'opening a conversation marks incoming messages as read');

  const unreadAfterOpen = await api('/api/messages/unread-count', 'GET', undefined, consultantToken);
  assert.equal(unreadAfterOpen.status, 200);
  assert.equal(unreadAfterOpen.body.direct_messages_count, 0);
  const directAttachmentInvalidType = await api('/api/direct-chats/' + directChatId + '/messages/attachment', 'POST', {
    name: 'readme.txt',
    mimeType: 'text/plain',
    base64: 'aGVsbG8='
  }, clientToken);
  assert.equal(directAttachmentInvalidType.status, 400);
  assert.equal(directAttachmentInvalidType.body.error, 'INVALID_ATTACHMENT');

  const directAttachmentUnknownDelete = await api('/api/direct-chat-attachments/00000000-0000-0000-0000-000000000099', 'DELETE', {}, clientToken);
  assert.equal(directAttachmentUnknownDelete.status, 404);


  const pendingSlotStart = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const pendingSlotEnd = new Date(pendingSlotStart.getTime() + 60 * 60 * 1000);
  const blockedBeforeChamberReview = await api('/api/consultants/me/availability', 'POST', {
    startsAt: pendingSlotStart.toISOString(),
    endsAt: pendingSlotEnd.toISOString(),
    serviceFormat: 'ONLINE'
  }, consultantToken);
  assert.equal(blockedBeforeChamberReview.status, 403);
  assert.equal(blockedBeforeChamberReview.body.error, 'CONSULTANT_NOT_VERIFIED');

  const ownProfile = await api('/api/auth/me', 'GET', undefined, consultantToken);
  assert.equal(ownProfile.status, 200);
  assert.equal(ownProfile.body.user.office_address, 'г. Астана, пр. Мәңгілік Ел, 10');
  assert.equal(ownProfile.body.user.service_id_number, 'TEST-ID-2026');

  const pendingRequests = await api('/api/requests', 'GET', undefined, consultantToken);
  assert.equal(pendingRequests.status, 200);
  assert.equal(pendingRequests.body.requests.length, 0);

  const adminPhone = '+7703' + suffix;
  const adminPassword = 'CI-admin-password-123456';
  const adminHash = await bcrypt.hash(adminPassword, 10);
  await pool.query(
    "INSERT INTO users(full_name, phone, password_hash, role) VALUES($1,$2,$3,'ADMIN')",
    ['CI Test Administrator', adminPhone, adminHash]
  );
  const adminLogin = await api('/api/auth/login', 'POST', { phone: adminPhone, password: adminPassword });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.body.token;

  const chamberCreated = await api('/api/admin/chambers', 'POST', {
    name: 'CI Test Legal Consultants Chamber',
    region: 'Astana'
  }, adminToken);
  assert.equal(chamberCreated.status, 201);
  const chamberId = chamberCreated.body.chamber.id;

  const chamberVerified = await api('/api/admin/chambers/' + chamberId + '/verify', 'POST', {
    registrySource: 'CI TEST FIXTURE ONLY — simulated registry source, not an official verification'
  }, adminToken);
  assert.equal(chamberVerified.status, 200);
  assert.equal(chamberVerified.body.chamber.registry_verified, true);

  const chamberPhone = '+7704' + suffix;
  const chamberPassword = 'CI-chamber-password-123';
  const chamberAccount = await api('/api/admin/chamber-users', 'POST', {
    fullName: 'CI Test Chamber Representative',
    phone: chamberPhone,
    password: chamberPassword,
    chamberId
  }, adminToken);
  assert.equal(chamberAccount.status, 201);
  const chamberLogin = await api('/api/auth/login', 'POST', {
    phone: chamberPhone,
    password: chamberPassword
  });
  assert.equal(chamberLogin.status, 200);
  const chamberToken = chamberLogin.body.token;

  const membershipRequest = await api('/api/consultants/me/chamber-request', 'POST', {
    chamberId
  }, consultantToken);
  assert.equal(membershipRequest.status, 201);
  const membershipId = membershipRequest.body.membership.id;

  const membershipAccepted = await api('/api/chamber/memberships/' + membershipId, 'PATCH', {
    decision: 'ACCEPT'
  }, chamberToken);
  assert.equal(membershipAccepted.status, 200);

  const chamberInquiry = await api('/api/chambers/' + chamberId + '/inquiries', 'POST', {
    subject: 'Вопрос о порядке рассмотрения обращения',
    message: 'Прошу разъяснить порядок подачи и рассмотрения обращения непосредственно в палату.'
  }, clientToken);
  assert.equal(chamberInquiry.status, 201);
  const chamberInquiryId = chamberInquiry.body.inquiry.id;

  const clientInquiryHistory = await api('/api/my/chamber-inquiries?chamberId=' + chamberId, 'GET', undefined, clientToken);
  assert.equal(clientInquiryHistory.status, 200);
  assert.ok(clientInquiryHistory.body.inquiries.some((item) => item.id === chamberInquiryId && item.status === 'NEW'));

  const chamberInbox = await api('/api/chamber/inquiries', 'GET', undefined, chamberToken);
  assert.equal(chamberInbox.status, 200);
  assert.ok(chamberInbox.body.inquiries.some((item) => item.id === chamberInquiryId && item.client_name === 'CI Test Client'));

  const chamberInquiryReply = await api('/api/chamber/inquiries/' + chamberInquiryId + '/response', 'PATCH', {
    response: 'Ваше обращение получено. Порядок рассмотрения и необходимые документы указаны в правилах палаты.'
  }, chamberToken);
  assert.equal(chamberInquiryReply.status, 200);
  assert.equal(chamberInquiryReply.body.inquiry.status, 'ANSWERED');

  const answeredInquiryHistory = await api('/api/my/chamber-inquiries?chamberId=' + chamberId, 'GET', undefined, clientToken);
  assert.equal(answeredInquiryHistory.status, 200);
  assert.equal(answeredInquiryHistory.body.inquiries.find((item) => item.id === chamberInquiryId).chamber_response,
    'Ваше обращение получено. Порядок рассмотрения и необходимые документы указаны в правилах палаты.');

  const reviewQueue = await api('/api/chamber/consultants/verification', 'GET', undefined, chamberToken);
  assert.equal(reviewQueue.status, 200);
  assert.ok(reviewQueue.body.consultants.some((item) => item.id === consultantId));

  const verified = await api('/api/chamber/consultants/' + consultantId + '/verification', 'PATCH', {
    status: 'VERIFIED',
    note: 'CI test chamber review'
  }, chamberToken);
  assert.equal(verified.status, 200);
  assert.equal(verified.body.profile.verification_status, 'VERIFIED');

  const verifiedDirectory = await api('/api/consultants');
  assert.equal(verifiedDirectory.status, 200);
  assert.equal(verifiedDirectory.body.consultants.find((item) => item.id === consultantId).verification_status, 'VERIFIED');

  const publicChamberMembers = await api('/api/chambers/' + chamberId + '/members', 'GET', undefined, clientToken);
  assert.equal(publicChamberMembers.status, 200);
  assert.ok(publicChamberMembers.body.members.some((member) => member.id === consultantId));
  assert.equal(publicChamberMembers.body.members.find((member) => member.id === consultantId).full_name, 'CI Test Consultant');

  const forbiddenAdminVerification = await api('/api/admin/consultants/' + consultantId + '/verify', 'POST', {
    status: 'REJECTED',
    note: 'This route must no longer exist'
  }, adminToken);
  assert.equal(forbiddenAdminVerification.status, 404);

  const requestCreated = await api('/api/requests', 'POST', {
    title: 'Review of a service agreement',
    description: 'Please review the service agreement, identify risky clauses and explain suggested amendments.',
    category: 'Business and contracts',
    budgetMin: 10000,
    budgetMax: 50000,
    region: 'Astana',
    serviceFormat: 'ONLINE'
  }, clientToken);
  assert.equal(requestCreated.status, 201);
  const requestId = requestCreated.body.request.id;

  const timeline = await api('/api/requests/' + requestId + '/timeline', 'GET', undefined, clientToken);
  assert.equal(timeline.status, 200);
  assert.equal(timeline.body.events.length, 1);
  const knowledge = await api('/api/knowledge/articles', 'GET', undefined, clientToken);
  assert.equal(knowledge.status, 200);
  assert.ok(knowledge.body.articles.length >= 5);
  const assistant = await api('/api/assistant/triage', 'POST', { question: 'Работодатель задерживает выплату заработной платы и не отвечает на обращения.' }, clientToken);
  assert.equal(assistant.status, 200);
  assert.equal(assistant.body.category, 'Трудовое право');
  assert.ok(assistant.body.disclaimer.includes('не искусственный интеллект'));

  const beforeHelper = await api('/api/assistant/conversations', 'GET', undefined, clientToken);
  assert.equal(beforeHelper.status, 200);
  const helperReply = await api('/api/assistant/chat', 'POST', {
    message: 'Объясните, какие документы нужны для подготовки гражданского иска.'
  }, clientToken);
  assert.equal(helperReply.status, 200);
  assert.equal(helperReply.body.assistantMessage.model, 'FREE_HELPER');
  assert.ok(helperReply.body.assistantMessage.content.includes('Бесплатный помощник'));
  assert.ok(helperReply.body.disclaimer.includes('Бесплатный помощник'));
  const afterHelper = await api('/api/assistant/conversations', 'GET', undefined, clientToken);
  assert.equal(afterHelper.body.conversations.length, beforeHelper.body.conversations.length + 1,
    'free helper must work without any external AI API key');

  const savedMerchantId = config.freedomPayMerchantId;
  const savedPaymentSecret = config.freedomPaySecretKey;
  config.freedomPayMerchantId = '';
  config.freedomPaySecretKey = '';
  const paymentNotConfigured = await api('/api/payments/requests/not-a-real-request/checkout', 'POST', {}, clientToken);
  assert.equal(paymentNotConfigured.status, 503);
  assert.equal(paymentNotConfigured.body.error, 'PAYMENTS_NOT_CONFIGURED');
  config.freedomPayMerchantId = savedMerchantId;
  config.freedomPaySecretKey = savedPaymentSecret;
  const matches = await api('/api/consultants/match?category=Business%20and%20contracts&region=Astana', 'GET', undefined, clientToken);
  assert.equal(matches.status, 200);
  assert.ok(Array.isArray(matches.body.consultants));

  const slotStart = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const slotEnd = new Date(slotStart.getTime() + 60 * 60 * 1000);
  const slotCreated = await api('/api/consultants/me/availability', 'POST', {
    startsAt: slotStart.toISOString(), endsAt: slotEnd.toISOString(), serviceFormat: 'ONLINE'
  }, consultantToken);
  assert.equal(slotCreated.status, 201);
  const booked = await api('/api/consultations/book', 'POST', {
    slotId: slotCreated.body.slot.id, topic: 'Консультация по договорному спору'
  }, clientToken);
  assert.equal(booked.status, 201);
  const consultantBookings = await api('/api/consultations/mine', 'GET', undefined, consultantToken);
  assert.equal(consultantBookings.status, 200);
  assert.equal(consultantBookings.body.bookings.length, 1);
  const bookingConfirmed = await api('/api/consultations/' + booked.body.booking.id + '/respond', 'PATCH', {
    decision: 'CONFIRMED'
  }, consultantToken);
  assert.equal(bookingConfirmed.status, 200);
  assert.equal(bookingConfirmed.body.booking.status, 'CONFIRMED');

  const visibleRequests = await api('/api/requests', 'GET', undefined, consultantToken);
  assert.equal(visibleRequests.status, 200);
  assert.equal(visibleRequests.body.requests.length, 1);

  // A client can assign a new order directly to a verified, available specialist without publishing an open request.
  const makeAvailable = await api('/api/consultants/me', 'PUT', { publicStatus: 'AVAILABLE' }, consultantToken);
  assert.equal(makeAvailable.status, 200);
  const directOrder = await api('/api/consultants/' + consultantId + '/orders', 'POST', {
    title: 'Direct order from the professionals directory',
    description: 'Please prepare a legal review of the documents and explain the next steps for this matter.',
    category: 'Civil law',
    budgetMin: 7000,
    budgetMax: 30000,
    region: 'Astana',
    serviceFormat: 'ONLINE'
  }, clientToken);
  assert.equal(directOrder.status, 201);
  assert.equal(directOrder.body.request.status, 'ASSIGNED');
  assert.equal(directOrder.body.request.assigned_consultant_id, consultantId);
  const directOrderProposals = await api('/api/requests/' + directOrder.body.request.id + '/proposals', 'GET', undefined, clientToken);
  assert.equal(directOrderProposals.status, 200);
  assert.equal(directOrderProposals.body.proposals.length, 0,
    'a direct order must not need a proposal or publication in the open marketplace');
  const consultantOrders = await api('/api/requests', 'GET', undefined, consultantToken);
  assert.ok(consultantOrders.body.requests.some((item) => item.id === directOrder.body.request.id));
  const clientOrders = await api('/api/requests', 'GET', undefined, clientToken);
  assert.ok(clientOrders.body.requests.some((item) => item.id === directOrder.body.request.id && item.status === 'ASSIGNED'));
  const professionalCannotCreateDirectOrders = await api('/api/consultants/' + consultantId + '/orders', 'POST', {
    title: 'Invalid order from a professional account',
    description: 'This request must be rejected because the caller is not a client account.',
    category: 'Civil law'
  }, consultantToken);
  assert.equal(professionalCannotCreateDirectOrders.status, 403);

  // A request without an accepted proposal can be removed from the client's list.
  const unacceptedRequest = await api('/api/requests', 'POST', {
    title: 'Request to remove before acceptance',
    description: 'A test request which will be removed before any professional accepts it.',
    category: 'CI tests',
    serviceFormat: 'ONLINE'
  }, clientToken);
  assert.equal(unacceptedRequest.status, 201);
  const unacceptedId = unacceptedRequest.body.request.id;
  const removedByProfessional = await api('/api/requests/' + unacceptedId, 'DELETE', undefined, consultantToken);
  assert.equal(removedByProfessional.status, 403);
  const removedRequest = await api('/api/requests/' + unacceptedId, 'DELETE', undefined, clientToken);
  assert.equal(removedRequest.status, 200);
  const clientRequestsAfterRemove = await api('/api/requests', 'GET', undefined, clientToken);
  assert.ok(!clientRequestsAfterRemove.body.requests.some((item) => item.id === unacceptedId));

  // An assigned request may be closed while a contract is still awaiting the second consent.
  const cancellableRequest = await api('/api/requests', 'POST', {
    title: 'Request to close before agreement activation',
    description: 'A test request that will be cancelled before the agreement is active.',
    category: 'CI tests',
    serviceFormat: 'ONLINE'
  }, clientToken);
  assert.equal(cancellableRequest.status, 201);
  const cancellableId = cancellableRequest.body.request.id;
  const cancellableProposal = await api('/api/requests/' + cancellableId + '/proposals', 'POST', {
    price: 5000,
    message: 'I can help with this test request.'
  }, consultantToken);
  assert.equal(cancellableProposal.status, 201);
  const acceptedCancellableProposal = await api('/api/proposals/' + cancellableProposal.body.proposal.id + '/accept', 'POST', {}, clientToken);
  assert.equal(acceptedCancellableProposal.status, 200);
  const pendingAgreement = await api('/api/requests/' + cancellableId + '/agreement', 'POST', {
    amount: 5000,
    paymentMethod: 'BANK_TRANSFER',
    paymentTiming: 'AFTER',
    startAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    deadlineAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    workList: ['Тестовая консультация'],
    clientRequirements: 'Провести тестовую консультацию по заявке.'
  }, clientToken);
  assert.equal(pendingAgreement.status, 201);
  const partlyAcceptedAgreement = await api('/api/agreements/' + pendingAgreement.body.agreement.id + '/accept', 'PATCH', {}, clientToken);
  assert.equal(partlyAcceptedAgreement.status, 200);
  assert.equal(partlyAcceptedAgreement.body.agreement.status, 'PENDING_ACCEPTANCE');

  const cancelledRequest = await api('/api/requests/' + cancellableId + '/cancel', 'PATCH', {
    reason: 'Отсутствие необходимости в юридической услуге.'
  }, clientToken);
  assert.equal(cancelledRequest.status, 200);
  const clientRequestsAfterCancel = await api('/api/requests', 'GET', undefined, clientToken);
  const cancelledCard = clientRequestsAfterCancel.body.requests.find((item) => item.id === cancellableId);
  assert.equal(cancelledCard.status, 'CANCELLED');
  assert.equal(cancelledCard.agreement_status, 'CANCELLED');
  const cancelledAgreementDownload = await rawApi('/api/agreements/' + pendingAgreement.body.agreement.id + '/document', clientToken);
  assert.equal(cancelledAgreementDownload.status, 409);


  const proposalCreated = await api('/api/requests/' + requestId + '/proposals', 'POST', {
    price: 25000,
    message: 'I will review the agreement and provide a written list of risks and revisions.'
  }, consultantToken);
  assert.equal(proposalCreated.status, 201);
  const proposalId = proposalCreated.body.proposal.id;

  const proposals = await api('/api/requests/' + requestId + '/proposals', 'GET', undefined, clientToken);
  assert.equal(proposals.status, 200);
  assert.equal(proposals.body.proposals.length, 1);

  const accepted = await api('/api/proposals/' + proposalId + '/accept', 'POST', {}, clientToken);
  assert.equal(accepted.status, 200);


  // A downloadable contract is available only after both parties confirm its terms.
  const agreementStart = new Date(Date.now() + 60 * 60 * 1000);
  const agreementDeadline = new Date(agreementStart.getTime() + 7 * 24 * 60 * 60 * 1000);
  const agreementCreated = await api('/api/requests/' + requestId + '/agreement', 'POST', {
    amount: 25000,
    paymentMethod: 'BANK_TRANSFER',
    paymentTiming: 'AFTER',
    startAt: agreementStart.toISOString(),
    deadlineAt: agreementDeadline.toISOString(),
    workList: ['Проверка договора', 'Подготовка письменных рекомендаций'],
    clientRequirements: 'Проверить риски и предложить поправки к условиям договора.',
    additionalTerms: 'Связь через чат приложения.'
  }, clientToken);
  assert.equal(agreementCreated.status, 201);
  const agreementId = agreementCreated.body.agreement.id;
  const agreementBeforeConsent = await rawApi('/api/agreements/' + agreementId + '/document', clientToken);
  assert.equal(agreementBeforeConsent.status, 409);

  const clientAgreementAccepted = await api('/api/agreements/' + agreementId + '/accept', 'PATCH', {}, clientToken);
  assert.equal(clientAgreementAccepted.status, 200);
  assert.equal(clientAgreementAccepted.body.agreement.status, 'PENDING_ACCEPTANCE');
  const consultantAgreementAccepted = await api('/api/agreements/' + agreementId + '/accept', 'PATCH', {}, consultantToken);
  assert.equal(consultantAgreementAccepted.status, 200);
  assert.equal(consultantAgreementAccepted.body.agreement.status, 'ACTIVE');

  const agreementWordClient = await rawApi('/api/agreements/' + agreementId + '/document', clientToken);
  assert.equal(agreementWordClient.status, 200);
  assert.ok(agreementWordClient.contentType.includes('application/msword'));
  assert.ok(agreementWordClient.disposition.includes('.doc'));
  assert.ok(agreementWordClient.text.includes('CI Test Client'));
  assert.ok(agreementWordClient.text.includes('CI Test Consultant'));
  assert.ok(agreementWordClient.text.includes('25'));
  const agreementWordConsultant = await rawApi('/api/agreements/' + agreementId + '/document', consultantToken);
  assert.equal(agreementWordConsultant.status, 200);

  const completionCreated = await api('/api/agreements/' + agreementId + '/completion', 'POST', {
    completionNote: 'Проверка документа выполнена, рекомендации переданы клиенту.'
  }, consultantToken);
  assert.equal(completionCreated.status, 201);
  const completionId = completionCreated.body.completion.id;
  const firstCompletionConfirm = await api('/api/completions/' + completionId + '/confirm', 'PATCH', {}, clientToken);
  assert.equal(firstCompletionConfirm.status, 200);
  assert.equal(firstCompletionConfirm.body.completion.status, 'PENDING');
  const actBeforeMutualConfirm = await rawApi('/api/agreements/' + agreementId + '/act', clientToken);
  assert.equal(actBeforeMutualConfirm.status, 409);
  const secondCompletionConfirm = await api('/api/completions/' + completionId + '/confirm', 'PATCH', {}, consultantToken);
  assert.equal(secondCompletionConfirm.status, 200);
  assert.equal(secondCompletionConfirm.body.completion.status, 'CONFIRMED');

  const actWordClient = await rawApi('/api/agreements/' + agreementId + '/act', clientToken);
  assert.equal(actWordClient.status, 200);
  assert.ok(actWordClient.contentType.includes('application/msword'));
  assert.ok(actWordClient.text.includes('АКТ ОКАЗАННЫХ ЮРИДИЧЕСКИХ УСЛУГ'));
  assert.ok(actWordClient.text.includes('CI Test Client'));
  const actWordConsultant = await rawApi('/api/agreements/' + agreementId + '/act', consultantToken);
  assert.equal(actWordConsultant.status, 200);

  const complaint = await api('/api/complaints', 'POST', {
    respondentConsultantId: consultantId,
    requestId,
    subject: 'CI test complaint',
    description: 'This complaint is a test fixture to check that the API routes a client complaint to the assigned consultant chamber.'
  }, clientToken);
  assert.equal(complaint.status, 201);
  assert.equal(complaint.body.complaint.chamber_id, chamberId);

  const inbox = await api('/api/chamber/complaints', 'GET', undefined, chamberToken);
  assert.equal(inbox.status, 200);
  assert.equal(inbox.body.complaints.length, 1);
  assert.equal(inbox.body.complaints[0].id, complaint.body.complaint.id);

  const movedToReview = await api('/api/chamber/complaints/' + complaint.body.complaint.id, 'PATCH', {
    status: 'UNDER_REVIEW'
  }, chamberToken);
  assert.equal(movedToReview.status, 200);
  assert.equal(movedToReview.body.complaint.status, 'UNDER_REVIEW');

  const ownerOnly = await api('/api/requests/' + requestId, 'GET', undefined, consultantToken);
  assert.equal(ownerOnly.status, 403);

  const selfChamber = await api('/api/auth/register', 'POST', {
    fullName: 'CI Self Registered Chamber Representative',
    phone: '+7705' + suffix,
    password,
    role: 'CHAMBER',
    chamberName: 'CI Self Registered Chamber',
    chamberRegion: 'Astana',
    chamberPhone: '+7705' + suffix
  });
  assert.equal(selfChamber.status, 201);
  assert.equal(selfChamber.body.chamber.status, 'PENDING');
  const selfChamberToken = selfChamber.body.token;
  const selfChamberId = selfChamber.body.chamber.id;

  const independentConsultant = await api('/api/auth/register', 'POST', {
    fullName: 'CI Independent Consultant',
    phone: '+7706' + suffix,
    password,
    role: 'CONSULTANT'
  });
  assert.equal(independentConsultant.status, 201);
  const independentConsultantToken = independentConsultant.body.token;

  const independentMembershipRequest = await api('/api/consultants/me/chamber-request', 'POST', {
    chamberId: selfChamberId
  }, independentConsultantToken);
  assert.equal(independentMembershipRequest.status, 201);
  assert.equal(independentMembershipRequest.body.membership.status, 'REQUESTED');

  const chamberMemberships = await api('/api/chamber/memberships', 'GET', undefined, selfChamberToken);
  assert.equal(chamberMemberships.status, 200);
  assert.equal(chamberMemberships.body.memberships.length, 1);
  const independentMembershipId = chamberMemberships.body.memberships[0].id;

  const chamberDecision = await api('/api/chamber/memberships/' + independentMembershipId, 'PATCH', {
    decision: 'ACCEPT',
    note: 'Membership confirmed by the chamber.'
  }, selfChamberToken);
  assert.equal(chamberDecision.status, 200);
  assert.equal(chamberDecision.body.membership.status, 'ACTIVE');

  // A professional can leave one chamber and apply to another without creating a new account.
  const leftChamber = await api('/api/consultants/me/chamber-membership/leave', 'POST', {}, independentConsultantToken);
  assert.equal(leftChamber.status, 200);
  const profileAfterLeaving = await api('/api/auth/me', 'GET', undefined, independentConsultantToken);
  assert.equal(profileAfterLeaving.body.user.membership_status, 'NONE');
  assert.equal(profileAfterLeaving.body.user.consultant_chamber_id, null);

  const movedMembershipRequest = await api('/api/consultants/me/chamber-request', 'POST', {
    chamberId
  }, independentConsultantToken);
  assert.equal(movedMembershipRequest.status, 201);
  const movedMembershipAccepted = await api('/api/chamber/memberships/' + movedMembershipRequest.body.membership.id, 'PATCH', {
    decision: 'ACCEPT',
    note: 'Transfer from another chamber.'
  }, chamberToken);
  assert.equal(movedMembershipAccepted.status, 200);
  const profileAfterSwitch = await api('/api/auth/me', 'GET', undefined, independentConsultantToken);
  assert.equal(profileAfterSwitch.body.user.membership_status, 'ACTIVE');
  assert.equal(profileAfterSwitch.body.user.consultant_chamber_id, chamberId);

  const consultantMe = await api('/api/auth/me', 'GET', undefined, independentConsultantToken);
  assert.equal(consultantMe.status, 200);
  assert.equal(consultantMe.body.user.membership_status, 'ACTIVE');
  assert.equal(consultantMe.body.user.consultant_chamber_id, chamberId);

  const membershipBasedAccess = await api('/api/requests', 'GET', undefined, independentConsultantToken);
  assert.equal(membershipBasedAccess.status, 200);
  assert.equal(membershipBasedAccess.body.notice, undefined);

  const advocateRegistration = await api('/api/auth/register', 'POST', {
    fullName: 'CI Test Advocate',
    phone: '+7707' + suffix,
    password,
    role: 'ADVOCATE',
    advocateLicenseNumber: 'ADV-CI-' + suffix,
    advocateLicenseIssuedAt: '2024-02-01'
  });
  assert.equal(advocateRegistration.status, 201);
  assert.equal(advocateRegistration.body.user.role, 'ADVOCATE');
  const advocateId = advocateRegistration.body.user.id;
  const advocateToken = advocateRegistration.body.token;

  const advocateMe = await api('/api/auth/me', 'GET', undefined, advocateToken);
  assert.equal(advocateMe.status, 200);
  assert.equal(advocateMe.body.user.advocate_license_number, 'ADV-CI-' + suffix);

  const advocatePendingSlot = await api('/api/consultants/me/availability', 'POST', {
    startsAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
    endsAt: new Date(Date.now() + 49 * 60 * 60 * 1000).toISOString(),
    serviceFormat: 'ONLINE'
  }, advocateToken);
  assert.equal(advocatePendingSlot.status, 403);
  assert.equal(advocatePendingSlot.body.error, 'CONSULTANT_NOT_VERIFIED');

  const advocateMembershipRequest = await api('/api/consultants/me/chamber-request', 'POST', {
    chamberId: selfChamberId
  }, advocateToken);
  assert.equal(advocateMembershipRequest.status, 201);
  const advocateMembershipId = advocateMembershipRequest.body.membership.id;

  const advocateMembershipAccepted = await api('/api/chamber/memberships/' + advocateMembershipId, 'PATCH', {
    decision: 'ACCEPT',
    note: 'CI advocate membership test'
  }, selfChamberToken);
  assert.equal(advocateMembershipAccepted.status, 200);

  const advocateQueue = await api('/api/chamber/consultants/verification', 'GET', undefined, selfChamberToken);
  assert.equal(advocateQueue.status, 200);
  assert.ok(advocateQueue.body.consultants.some((item) => item.id === advocateId));

  const advocateVerified = await api('/api/chamber/consultants/' + advocateId + '/verification', 'PATCH', {
    status: 'VERIFIED',
    note: 'CI test advocate verification'
  }, selfChamberToken);
  assert.equal(advocateVerified.status, 200);
  assert.equal(advocateVerified.body.profile.verification_status, 'VERIFIED');

  const advocateSlot = await api('/api/consultants/me/availability', 'POST', {
    startsAt: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
    endsAt: new Date(Date.now() + 73 * 60 * 60 * 1000).toISOString(),
    serviceFormat: 'ONLINE'
  }, advocateToken);
  assert.equal(advocateSlot.status, 201);

  const pushToken = 'ci-test-fcm-token-' + 'x'.repeat(120);
  const pushRegistered = await api('/api/push-tokens', 'POST', { token: pushToken, platform: 'ANDROID' }, advocateToken);
  assert.equal(pushRegistered.status, 200);
  assert.equal(pushRegistered.body.registered, true);
  const pushRemoved = await api('/api/push-tokens', 'DELETE', { token: pushToken }, advocateToken);
  assert.equal(pushRemoved.status, 200);
  assert.equal(pushRemoved.body.removed, true);

  // A deleted advocate becomes a timestamped tombstone in other users' conversations and the public directory.
  const advocateConversation = await api('/api/direct-chats', 'POST', { consultantId: advocateId }, clientToken);
  assert.equal(advocateConversation.status, 201);
  const advocateConversationId = advocateConversation.body.conversation.id;
  const advocateMessage = await api('/api/direct-chats/' + advocateConversationId + '/messages', 'POST', {
    body: 'Проверка очистки переписки после удаления аккаунта.'
  }, clientToken);
  assert.equal(advocateMessage.status, 201);

  const deletedAdvocate = await api('/api/account', 'DELETE', { password }, advocateToken);
  assert.equal(deletedAdvocate.status, 200);
  assert.ok(deletedAdvocate.body.deletedAt);
  assert.equal(Number.isNaN(Date.parse(deletedAdvocate.body.deletedAt)), false);
  const advocateTombstone = await pool.query(
    'SELECT full_name,phone,status,deleted_at,avatar_url FROM users WHERE id=$1',
    [advocateId]
  );
  assert.equal(advocateTombstone.rows[0].full_name, 'Удалённый профиль');
  assert.equal(advocateTombstone.rows[0].status, 'SUSPENDED');
  assert.ok(advocateTombstone.rows[0].deleted_at);
  assert.equal(advocateTombstone.rows[0].avatar_url, null);
  const advocateProfileRemoved = await pool.query('SELECT user_id FROM consultant_profiles WHERE user_id=$1', [advocateId]);
  assert.equal(advocateProfileRemoved.rowCount, 0);
  const advocateChatsSeenByClient = await api('/api/direct-chats', 'GET', undefined, clientToken);
  const advocateTombstoneChat = advocateChatsSeenByClient.body.conversations.find((item) => item.id === advocateConversationId);
  assert.ok(advocateTombstoneChat);
  assert.equal(advocateTombstoneChat.other_name, 'Удалённый профиль');
  assert.ok(advocateTombstoneChat.other_deleted_at);
  const advocateChatMessagesAfterDelete = await api('/api/direct-chats/' + advocateConversationId + '/messages', 'GET', undefined, clientToken);
  assert.equal(advocateChatMessagesAfterDelete.status, 200);
  assert.equal(advocateChatMessagesAfterDelete.body.messages.length, 0);
  const messageToDeletedAdvocate = await api('/api/direct-chats/' + advocateConversationId + '/messages', 'POST', {
    body: 'Сообщение после удаления профиля.'
  }, clientToken);
  assert.equal(messageToDeletedAdvocate.status, 410);
  const publicDeletedProfessionals = await api('/api/consultants');
  assert.ok(publicDeletedProfessionals.body.deletedProfiles.some((item) => item.id === advocateId && item.deleted_at));

  // Deleting a consultant also removes their professional record and closes orders they had accepted.
  const deletedConsultant = await api('/api/account', 'DELETE', { password }, consultantToken);
  assert.equal(deletedConsultant.status, 200);
  const consultantTombstone = await pool.query(
    'SELECT full_name,status,deleted_at FROM users WHERE id=$1',
    [consultantId]
  );
  assert.equal(consultantTombstone.rows[0].full_name, 'Удалённый профиль');
  assert.equal(consultantTombstone.rows[0].status, 'SUSPENDED');
  assert.ok(consultantTombstone.rows[0].deleted_at);
  const requestAfterProfessionalDelete = await api('/api/requests', 'GET', undefined, clientToken);
  const retainedOrder = requestAfterProfessionalDelete.body.requests.find((item) => item.id === requestId);
  assert.ok(retainedOrder, 'client keeps the order history after professional deletes their account');
  assert.equal(retainedOrder.status, 'CANCELLED');
  assert.ok(retainedOrder.assigned_consultant_deleted_at);
  assert.match(retainedOrder.cancellation_reason, /Исполнитель удалил профиль/);

  // Chamber deletion keeps an anonymized chamber marker visible but detaches its members.
  const deletedChamber = await api('/api/account', 'DELETE', { password: chamberPassword }, chamberToken);
  assert.equal(deletedChamber.status, 200);
  const chamberTombstone = await pool.query(
    'SELECT name,status,deleted_at,phone,email,registry_number FROM chambers WHERE id=$1',
    [chamberId]
  );
  assert.equal(chamberTombstone.rows[0].name, 'Профиль палаты удалён');
  assert.equal(chamberTombstone.rows[0].status, 'INACTIVE');
  assert.ok(chamberTombstone.rows[0].deleted_at);
  assert.equal(chamberTombstone.rows[0].phone, null);
  assert.equal(chamberTombstone.rows[0].email, null);
  assert.equal(chamberTombstone.rows[0].registry_number, null);
  const visibleChambers = await api('/api/chambers');
  assert.ok(visibleChambers.body.chambers.some((item) => item.id === chamberId && item.deleted_at));
  const memberAfterChamberDelete = await api('/api/auth/me', 'GET', undefined, independentConsultantToken);
  assert.equal(memberAfterChamberDelete.body.user.consultant_chamber_id, null);
  assert.equal(memberAfterChamberDelete.body.user.membership_status, 'NONE');

  const deletedSelfChamber = await api('/api/account', 'DELETE', { password }, selfChamberToken);
  assert.equal(deletedSelfChamber.status, 200);
  const selfChamberTombstone = await pool.query(
    'SELECT name,status,deleted_at FROM chambers WHERE id=$1',
    [selfChamberId]
  );
  assert.equal(selfChamberTombstone.rows[0].name, 'Профиль палаты удалён');
  assert.ok(selfChamberTombstone.rows[0].deleted_at);

  // Client deletion clears owned requests/documents/messages and leaves only a tombstone for other users.
  const clientToIndependentChat = await api('/api/direct-chats', 'POST', {
    consultantId: independentConsultant.body.user.id
  }, clientToken);
  assert.equal(clientToIndependentChat.status, 201);
  const clientToIndependentChatId = clientToIndependentChat.body.conversation.id;
  const clientMessage = await api('/api/direct-chats/' + clientToIndependentChatId + '/messages', 'POST', {
    body: 'Проверка удаления личной переписки клиента.'
  }, clientToken);
  assert.equal(clientMessage.status, 201);

  const deletedClient = await api('/api/account', 'DELETE', { password }, clientToken);
  assert.equal(deletedClient.status, 200);
  assert.ok(deletedClient.body.deletedAt);
  const clientTombstone = await pool.query(
    'SELECT full_name,phone,status,deleted_at FROM users WHERE id=$1',
    [clientId]
  );
  assert.equal(clientTombstone.rows[0].full_name, 'Удалённый профиль');
  assert.equal(clientTombstone.rows[0].status, 'SUSPENDED');
  assert.ok(clientTombstone.rows[0].deleted_at);
  const clientProfileDocs = await pool.query(
    "SELECT id FROM profile_documents WHERE uploaded_by=$1 OR owner_id=$1",
    [clientId]
  );
  assert.equal(clientProfileDocs.rowCount, 0);
  const clientRequestsRemoved = await pool.query('SELECT id FROM service_requests WHERE client_id=$1', [clientId]);
  assert.equal(clientRequestsRemoved.rowCount, 0);
  const clientPushTokensRemoved = await pool.query('SELECT id FROM push_tokens WHERE user_id=$1', [clientId]);
  assert.equal(clientPushTokensRemoved.rowCount, 0);
  const clientConversationSeenByProfessional = await api('/api/direct-chats', 'GET', undefined, independentConsultantToken);
  const clientTombstoneChat = clientConversationSeenByProfessional.body.conversations.find((item) => item.id === clientToIndependentChatId);
  assert.ok(clientTombstoneChat);
  assert.equal(clientTombstoneChat.other_name, 'Удалённый профиль');
  assert.equal(clientTombstoneChat.other_role, 'CLIENT');
  assert.ok(clientTombstoneChat.other_deleted_at);
  const clientChatMessagesAfterDelete = await api('/api/direct-chats/' + clientToIndependentChatId + '/messages', 'GET', undefined, independentConsultantToken);
  assert.equal(clientChatMessagesAfterDelete.status, 200);
  assert.equal(clientChatMessagesAfterDelete.body.messages.length, 0);

});

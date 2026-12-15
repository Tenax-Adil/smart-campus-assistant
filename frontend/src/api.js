const rawBaseUrl = import.meta.env.VITE_API_BASE_URL || '';
export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, '');

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png']);
const ADMIN_TOKEN_KEY = 'sca_admin_token';
const ADMIN_EXP_KEY = 'sca_admin_expires_at';
const STUDENT_ROLL_KEY = 'sca_student_roll_no';

export function getAdminToken() {
  try {
    const token = sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
    const exp = sessionStorage.getItem(ADMIN_EXP_KEY) || '';
    if (!token) return '';
    if (exp && Date.parse(exp) <= Date.now()) {
      clearAdminSession();
      return '';
    }
    return token;
  } catch {
    return '';
  }
}

export function setAdminSession(token, expiresAt) {
  try {
    sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
    if (expiresAt) sessionStorage.setItem(ADMIN_EXP_KEY, expiresAt);
  } catch {
    // ignore storage errors
  }
}

export function clearAdminSession() {
  try {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    sessionStorage.removeItem(ADMIN_EXP_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getSavedStudentRollNo() {
  try {
    return localStorage.getItem(STUDENT_ROLL_KEY) || '';
  } catch {
    return '';
  }
}

export function saveStudentRollNo(rollNo) {
  try {
    if (rollNo) localStorage.setItem(STUDENT_ROLL_KEY, rollNo);
  } catch {
    // ignore storage errors
  }
}

async function requestJson(path, options = {}, { auth = false } = {}) {
  if (!API_BASE_URL) {
    throw new Error('VITE_API_BASE_URL is not configured in frontend/.env');
  }

  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (auth) {
    const token = getAdminToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }

  if (!response.ok) {
    if (response.status === 401 && auth) {
      clearAdminSession();
    }
    const err = new Error(data?.error || data?.message || `HTTP ${response.status}`);
    err.status = response.status;
    throw err;
  }

  return data;
}

export async function adminLogin(passcode) {
  const data = await requestJson('/admin/login', {
    method: 'POST',
    body: JSON.stringify({ passcode }),
  });
  setAdminSession(data.token, data.expiresAt);
  return data;
}

export async function fetchTickets(filters = {}) {
  const params = new URLSearchParams();
  if (filters.ticketId) params.set('ticketId', filters.ticketId);
  if (filters.rollNo) params.set('rollNo', filters.rollNo);
  if (filters.status && filters.status !== 'All') params.set('status', filters.status);
  if (filters.category && filters.category !== 'All') params.set('category', filters.category);
  if (filters.priority && filters.priority !== 'All') params.set('priority', filters.priority);
  const query = params.toString() ? `?${params.toString()}` : '';
  const data = await requestJson(`/tickets${query}`, { method: 'GET' });
  if (Array.isArray(data)) return data;
  return data?.tickets || [];
}

export async function uploadImageDirectlyToS3(file, { purpose = 'issue', ticketId = '', onStage } = {}) {
  if (!file) throw new Error('No file selected.');

  const mime = (file.type || '').toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mime)) {
    throw new Error('Please upload a JPEG or PNG image file.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Image exceeds the 5 MB upload limit.');
  }

  onStage?.('presigning');
  const presign = await requestJson(
    '/uploads/presign',
    {
      method: 'POST',
      body: JSON.stringify({
        contentType: mime,
        purpose,
        ...(ticketId ? { ticketId } : {}),
      }),
    },
    { auth: purpose === 'resolution' }
  );

  onStage?.('uploading');
  const putResp = await fetch(presign.uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': presign.contentType,
    },
    body: file,
  });

  if (!putResp.ok) {
    throw new Error(`Direct S3 upload failed (HTTP ${putResp.status}).`);
  }

  if (purpose === 'issue') {
    onStage?.('analyzing');
    const analyzed = await requestJson('/uploads/analyze', {
      method: 'POST',
      body: JSON.stringify({ imageKey: presign.imageKey }),
    });
    return {
      imageKey: presign.imageKey,
      previewUrl: analyzed.imageUrl || presign.previewUrl,
      rekognitionLabels: analyzed.rekognitionLabels || [],
      suggestedCategory: analyzed.suggestedCategory || '',
      suggestedPriority: analyzed.suggestedPriority || '',
    };
  }

  return {
    imageKey: presign.imageKey,
    previewUrl: presign.previewUrl,
    rekognitionLabels: [],
    suggestedCategory: '',
    suggestedPriority: '',
  };
}

export async function createTicket(payload) {
  const created = await requestJson('/tickets', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (created?.rollNo) {
    saveStudentRollNo(created.rollNo);
  }
  return created;
}

export async function switchTicketVoice(ticketId, voiceLanguage) {
  return requestJson(`/tickets/${encodeURIComponent(ticketId)}/voice`, {
    method: 'POST',
    body: JSON.stringify({ voiceLanguage }),
  });
}

export async function updateTicket(ticketId, updates) {
  return requestJson(
    `/tickets/${encodeURIComponent(ticketId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(updates),
    },
    { auth: true }
  );
}

export function exportTicketsToCsv(tickets) {
  const headers = [
    'Ticket ID',
    'Roll No',
    'Student Name',
    'Department',
    'Status',
    'Priority',
    'Category',
    'Location',
    'Issue Title',
    'Contact',
    'Assigned To',
    'Resolution Note',
    'Channel',
    'Created At',
    'Updated At',
  ];

  const escapeCsv = (val) => {
    const str = String(val ?? '');
    return `"${str.replace(/"/g, '""')}"`;
  };

  const rows = tickets.map((t) =>
    [
      t.ticketId,
      t.rollNo || '',
      t.studentName,
      t.department || '',
      t.status,
      t.priority,
      t.category,
      t.location,
      t.issueTitle,
      t.contactInfo || '',
      t.assignedTo || '',
      t.resolutionNote || '',
      t.channel || 'Web Portal',
      t.createdAt,
      t.updatedAt || t.createdAt,
    ]
      .map(escapeCsv)
      .join(',')
  );

  const csvContent = [headers.map(escapeCsv).join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `campus-tickets-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

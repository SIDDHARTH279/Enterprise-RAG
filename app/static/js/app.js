
// ============================================================
// ATLAS ENTERPRISE RAG - FRONTEND JAVASCRIPT
// Simple single-workspace UI. No login, tokens, or user accounts.
// ============================================================


// ------------------------------------------------------------
// 1. DOM HELPERS AND CONVERSATION
// ------------------------------------------------------------

const $ = id => document.getElementById(id);

// Single-workspace conversation identifier.
let conversationId =
    sessionStorage.getItem('atlas_conversation_id') ||
    crypto.randomUUID();

sessionStorage.setItem('atlas_conversation_id', conversationId);


// ------------------------------------------------------------
// 2. TOAST NOTIFICATIONS
// ------------------------------------------------------------

const toast = msg => {
    const el = $('toast');

    el.textContent = msg;
    el.style.display = 'block';

    setTimeout(() => {
        el.style.display = 'none';
    }, 4000);
};


// ------------------------------------------------------------
// 3. API HELPER
// ------------------------------------------------------------

const api = async (path, options = {}) => {

    const res = await fetch(path, {
        ...options,

        headers: {
            'Content-Type': 'application/json',
            ...(options.headers || {})
        }
    });

    const text = await res.text();

    let data = {};

    try {
        data = text ? JSON.parse(text) : {};
    } catch {
        throw new Error(
            `Invalid API response. HTTP ${res.status}`
        );
    }

    if (!res.ok) {
        throw new Error(
            data.detail || `Request failed: HTTP ${res.status}`
        );
    }

    return data;
};


// ------------------------------------------------------------
// 4. NEW CONVERSATION
// ------------------------------------------------------------

$('newChat').onclick = () => {

    conversationId = crypto.randomUUID();

    sessionStorage.setItem(
        'atlas_conversation_id',
        conversationId
    );

    $('messages').replaceChildren();

    toast('Started a new conversation');
};


// ------------------------------------------------------------
// 5. NAVIGATION
// ------------------------------------------------------------

function view(name) {

    ['chat', 'docs', 'approval', 'admin'].forEach(x => {

        $(x + 'View').classList.toggle(
            'hidden',
            x !== name
        );

        $(x + 'Tab').classList.toggle(
            'active',
            x === name
        );

    });

    $('heading').textContent = {
        chat: "Ask your organization's knowledge",
        docs: 'Document management',
        approval: 'Approval requests',
        admin: 'Operational overview'
    }[name];

    if (name === 'docs') loadDocs();

    if (name === 'admin') loadMetrics();

    if (name === 'approval') loadApprovals();
}


$('chatTab').onclick = () => view('chat');

$('docsTab').onclick = () => view('docs');

$('adminTab').onclick = () => view('admin');

$('approvalTab').onclick = () => view('approval');

$('refreshApprovals').onclick = loadApprovals;


// ------------------------------------------------------------
// 6. CHAT MESSAGE RENDERING
// ------------------------------------------------------------

function addMessage(content, kind, sources = []) {

    const el = document.createElement('div');

    el.className = 'message ' + kind;

    el.textContent = content;

    if (sources.length) {

        const wrap = document.createElement('div');

        wrap.className = 'sources';

        sources.forEach(s => {

            const d = document.createElement('details');

            const title = document.createElement('summary');

            title.textContent =
                `[${s.index}] ${s.title} — page ${s.page}`;

            const excerpt = document.createElement('p');

            excerpt.textContent = s.excerpt;

            d.append(title, excerpt);

            wrap.append(d);

        });

        el.append(wrap);

        const feedback = document.createElement('button');

        feedback.textContent = '👍 Helpful';

        feedback.onclick = async () => {

            try {

                await api('/api/feedback', {
                    method: 'POST',
                    body: JSON.stringify({
                        rating: 1
                    })
                });

                toast('Feedback saved');

            } catch (e) {

                toast(e.message);

            }

        };

        el.append(feedback);

    }

    $('messages').append(el);

    $('messages').scrollTo({
        top: $('messages').scrollHeight,
        behavior: 'smooth'
    });

}


// ------------------------------------------------------------
// 7. CHAT FORM
// ------------------------------------------------------------

$('chatForm').onsubmit = async e => {

    e.preventDefault();

    const q = $('question').value.trim();

    if (!q) return;

    addMessage(q, 'user');

    $('question').value = '';

    addMessage(
        'Searching approved documents...',
        'assistant'
    );

    const loading = $('messages').lastElementChild;

    try {

        const r = await api('/api/chat', {

            method: 'POST',

            body: JSON.stringify({
                question: q,
                conversation_id: conversationId
            })

        });

        loading.remove();

        addMessage(
            r.answer,
            'assistant',
            r.sources || []
        );

        if (r.status === 'pending_approval') {

            const btn = document.createElement('button');

            btn.textContent = 'Review approval request →';

            btn.onclick = () => view('approval');

            $('messages').lastElementChild.append(btn);

        }

    } catch (err) {

        loading.textContent = err.message;

    }

};


// ------------------------------------------------------------
// 8. SUGGESTED QUESTIONS
// ------------------------------------------------------------

document.querySelectorAll('[data-q]').forEach(b => {

    b.onclick = () => {

        $('question').value = b.dataset.q;

        $('question').focus();

    };

});


// ------------------------------------------------------------
// 9. DOCUMENT LIST
// ------------------------------------------------------------

async function loadDocs() {

    try {

        const r = await api('/api/documents');

        $('docs').replaceChildren(

            ...r.documents.map(d => {

                const row = document.createElement('div');

                row.textContent =
                    `${d.title} — ${d.status} (v${d.current_version})`;

                return row;

            })

        );

    } catch (e) {

        $('docs').textContent = e.message;

    }

}


// ------------------------------------------------------------
// 10. DOCUMENT UPLOAD
// ------------------------------------------------------------

$('uploadForm').onsubmit = async e => {

    e.preventDefault();

    const fileInput = $('file');

    const file = fileInput.files[0];

    if (!file) {

        toast('Please select a document first.');

        return;

    }

    // Maximum file size: 10 MB

    if (file.size > 10485760) {

        toast('Maximum file size is 10 MB.');

        return;

    }

    const allowedExtensions = [
        '.pdf',
        '.docx',
        '.txt',
        '.md'
    ];

    const extension = file.name
        .slice(file.name.lastIndexOf('.'))
        .toLowerCase();

    if (!allowedExtensions.includes(extension)) {

        toast('Unsupported file format.');

        return;

    }

    const button = $('uploadForm').querySelector('button');

    button.disabled = true;

    button.textContent = 'Uploading...';

    try {

        // STEP 1: Request presigned URL from FastAPI

        console.log(
            'STEP 1: Requesting S3 upload URL...'
        );

        const response = await api(
            '/api/documents/uploads',
            {
                method: 'POST',

                body: JSON.stringify({
                    filename: file.name
                })
            }
        );

        console.log(
            'Presigned URL received:',
            response.document_id
        );


        if (!response.upload_url || !response.headers) {

            throw new Error(
                'Invalid presigned URL response from backend.'
            );

        }


        // STEP 2: Upload PDF directly to AWS S3

        console.log(
            'STEP 2: Uploading file to S3...'
        );

        const uploadResponse = await fetch(
            response.upload_url,
            {
                method: 'PUT',

                headers: response.headers,

                body: file
            }
        );


        if (!uploadResponse.ok) {

            const errorText = await uploadResponse.text();

            console.error(
                'S3 upload failed:',
                {
                    status: uploadResponse.status,
                    response: errorText
                }
            );

            throw new Error(
                `S3 upload failed: HTTP ${uploadResponse.status}. Check browser console.`
            );

        }


        console.log(
            'STEP 2 COMPLETED: File uploaded to S3.'
        );

        toast('Uploaded to S3. Processing document...');


        // STEP 3: Notify FastAPI to start ingestion

        console.log(
            'STEP 3: Starting document ingestion...'
        );

        const result = await api(
            '/api/documents/complete',
            {
                method: 'POST',

                body: JSON.stringify({
                    document_id: response.document_id
                })
            }
        );


        console.log(
            'Ingestion result:',
            result
        );


        // STEP 4: Refresh document list

        await loadDocs();

        fileInput.value = '';

        toast('Document successfully indexed!');


    } catch (error) {

        console.error(
            'DOCUMENT UPLOAD ERROR:',
            error
        );

        toast(
            error.message || 'Document upload failed.'
        );

    } finally {

        button.disabled = false;

        button.textContent = 'Upload document';

    }

};


// ------------------------------------------------------------
// 11. ADMIN METRICS
// ------------------------------------------------------------

async function loadMetrics() {

    try {

        $('metrics').textContent = JSON.stringify(
            await api('/api/admin/metrics'),
            null,
            2
        );

        $('guardrailMetrics').textContent = JSON.stringify(
            await api('/api/admin/guardrails'),
            null,
            2
        );

    } catch (e) {

        $('metrics').textContent = e.message;

    }

}


// ------------------------------------------------------------
// 12. APPROVAL WORKFLOW
// ------------------------------------------------------------

async function loadApprovals() {

    const root = $('approvalList');

    root.textContent = 'Loading approvals...';

    try {

        const response = await api('/api/approvals');

        if (!Array.isArray(response.approvals)) {

            throw new Error(
                'Unexpected API response: approvals list missing'
            );

        }

        const approvals = response.approvals;

        const pending = approvals.filter(
            a => String(a.status).trim().toLowerCase() === 'pending'
        ).length;

        $('approvalSummary').textContent =
            `${pending} pending · ${approvals.length} total (most recent 100)`;

        root.replaceChildren();

        if (!approvals.length) {

            root.textContent =
                'No approval requests yet. Try asking the chatbot to delete a document.';

            return;

        }

        for (const a of approvals) {

            const card = document.createElement('article');

            card.className = 'approval-card';

            const header = document.createElement('div');

            header.className = 'approval-header';

            const title = document.createElement('strong');

            title.textContent = a.question;

            const badge = document.createElement('span');

            badge.className =
                'approval-status ' + a.status;

            badge.textContent = a.status;

            header.append(title, badge);

            card.append(header);

            const meta = document.createElement('p');

            meta.textContent =
                `Requested by ${a.requester} · ${new Date(a.created_at).toLocaleString()}`;

            card.append(meta);


            if (
                String(a.status).trim().toLowerCase() === 'pending'
            ) {

                const actions = document.createElement('div');

                actions.className = 'approval-actions';

                for (const [label, approve] of [
                    ['Approve', true],
                    ['Reject', false]
                ]) {

                    const button = document.createElement('button');

                    button.textContent = label;

                    button.className = approve
                        ? 'approve-button'
                        : 'reject-button';

                    button.onclick = async () => {

                        const decision = approve
                            ? 'approve'
                            : 'reject';

                        if (
                            !confirm(
                                `Are you sure you want to ${decision} this request? This records a decision only and does not execute the requested action.`
                            )
                        ) return;

                        button.disabled = true;

                        try {

                            const r = await api(
                                `/api/approvals/${encodeURIComponent(a.id)}/decision`,
                                {
                                    method: 'POST',

                                    body: JSON.stringify({
                                        approve
                                    })
                                }
                            );

                            toast(
                                `Request ${r.status}. No action executed.`
                            );

                            await loadApprovals();

                        } catch (e) {

                            toast(e.message);

                            button.disabled = false;

                        }

                    };

                    actions.append(button);

                }

                card.append(actions);

            } else {

                const info = document.createElement('p');

                info.textContent =
                    `Reviewed by ${a.reviewer || 'unknown'} · ${
                        a.reviewed_at
                            ? new Date(a.reviewed_at).toLocaleString()
                            : ''
                    } · No action executed`;

                card.append(info);

            }

            root.append(card);

        }

    } catch (e) {

        root.textContent =
            `Unable to load approvals: ${e.message}. Check /api/approvals and your Uvicorn terminal.`;

        console.error(
            'Approvals loading failed:',
            e
        );

    }

}


// ============================================================
// END OF ATLAS FRONTEND JAVASCRIPT
// ============================================================

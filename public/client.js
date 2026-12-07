// Classora client: landing, teacher dashboard, student entry,
// isolated classroom (public chat, files, audio-only WebRTC).
// Nothing is saved in the browser: tokens live only in memory.

const state = {
    teacherToken: null,
    teacherName: '',
    classes: [],
    editingClassId: null,
    inviteClassId: null, // from /class/<id>
    socket: null,
    myToken: null, // teacher or student token for the current class
    myClass: null,
    me: null, // { id, name, role, canSpeak }
    people: []
};

const $ = (id) => document.getElementById(id);

function showView(id) {
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('hidden', v.id !== id));
    window.scrollTo(0, 0);
}
document.querySelectorAll('[data-go]').forEach((btn) => {
    btn.addEventListener('click', () => showView(btn.dataset.go));
});

let toastTimer = null;
function toast(text) {
    const el = $('toast');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 3500);
}

async function api(path, options = {}, token = state.teacherToken) {
    const res = await fetch(path, {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: 'Bearer ' + token } : {}),
            ...(options.headers || {})
        }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'خطایی پیش آمد.');
    return data;
}

function inviteLink(cls) {
    return window.location.origin + '/class/' + cls.id;
}

// ---------- Teacher login ----------
$('teacherLoginBtn').addEventListener('click', async () => {
    const err = $('teacherError');
    err.classList.add('hidden');
    try {
        const data = await api('/api/teacher/login', {
            method: 'POST',
            body: JSON.stringify({ name: $('teacherName').value, password: $('teacherPassword').value })
        }, null);
        state.teacherToken = data.token;
        state.teacherName = data.name;
        $('teacherHello').textContent = 'سلام ' + data.name + ' 👋';
        await loadDashboard();
        showView('dashboard');
    } catch (e) {
        err.textContent = e.message;
        err.classList.remove('hidden');
    }
});
$('teacherPassword').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('teacherLoginBtn').click();
});

$('logoutBtn').addEventListener('click', () => {
    state.teacherToken = null;
    state.classes = [];
    showView('landing');
});

// ---------- Teacher dashboard ----------
async function loadDashboard() {
    const [list, stats] = await Promise.all([
        api('/api/classes'),
        api('/api/admin/stats').catch(() => null)
    ]);
    state.classes = list.classes;
    if (stats) {
        $('adminStats').textContent =
            stats.classCount + ' کلاس (' + stats.activeClassCount + ' فعال) — ' +
            stats.participantsNow + ' نفر الان آنلاین — ' + stats.fileCount + ' فایل';
    }
    renderClassGrid();
}

function renderClassGrid() {
    const grid = $('classGrid');
    grid.innerHTML = '';
    $('noClasses').classList.toggle('hidden', state.classes.length > 0);
    state.classes.forEach((cls) => {
        const card = document.createElement('div');
        card.className = 'card class-card';
        const created = new Date(cls.createdAt).toLocaleDateString('fa-IR');
        card.innerHTML =
            '<h3></h3>' +
            '<span class="badge' + (cls.active ? '' : ' off') + '">' + (cls.active ? 'فعال' : 'بسته') + '</span>' +
            '<div class="meta"></div>' +
            '<div class="class-actions"></div>';
        card.querySelector('h3').textContent = cls.title;
        card.querySelector('.meta').textContent =
            (cls.subject ? 'درس: ' + cls.subject + ' — ' : '') +
            (cls.grade ? 'پایه: ' + cls.grade + ' — ' : '') +
            'کد کلاس: ' + cls.code + ' — ساخته شده: ' + created + ' — ' +
            cls.participantCount + ' نفر الان در کلاس';
        const actions = card.querySelector('.class-actions');
        const addBtn = (label, className, handler) => {
            const b = document.createElement('button');
            b.className = 'btn btn-sm ' + className;
            b.textContent = label;
            b.addEventListener('click', handler);
            actions.appendChild(b);
        };
        addBtn('ورود به کلاس', 'btn-primary', () => enterClass(cls, state.teacherToken));
        addBtn('کپی لینک دعوت', 'btn-outline', async () => {
            try {
                await navigator.clipboard.writeText(inviteLink(cls));
                toast('لینک دعوت کپی شد ✅');
            } catch (e) {
                prompt('لینک دعوت کلاس:', inviteLink(cls));
            }
        });
        addBtn('اشتراک‌گذاری', 'btn-outline', async () => {
            const link = inviteLink(cls);
            if (navigator.share) {
                try { await navigator.share({ title: cls.title, text: 'لینک ورود به کلاس ' + cls.title, url: link }); } catch (e) { /* cancelled */ }
            } else {
                try { await navigator.clipboard.writeText(link); toast('لینک دعوت کپی شد ✅'); }
                catch (e) { prompt('لینک دعوت کلاس:', link); }
            }
        });
        addBtn('ویرایش', 'btn-ghost', () => openClassModal(cls));
        addBtn(cls.active ? 'بستن کلاس' : 'باز کردن کلاس', 'btn-ghost', async () => {
            await api('/api/classes/' + cls.id + '/toggle-active', { method: 'POST' });
            await loadDashboard();
        });
        addBtn('حذف', 'btn-danger-ghost', async () => {
            if (!confirm('کلاس «' + cls.title + '» حذف شود؟ پیام‌ها و فایل‌هایش هم پاک می‌شوند.')) return;
            await api('/api/classes/' + cls.id, { method: 'DELETE' });
            await loadDashboard();
            toast('کلاس حذف شد.');
        });
        grid.appendChild(card);
    });
}

// Create / edit class
function openClassModal(cls) {
    state.editingClassId = cls ? cls.id : null;
    $('classModalTitle').textContent = cls ? 'ویرایش کلاس' : 'کلاس جدید';
    $('cfTitle').value = cls ? cls.title : '';
    $('cfSubject').value = cls ? cls.subject : '';
    $('cfDescription').value = cls ? cls.description : '';
    $('cfGrade').value = cls ? cls.grade : '';
    $('cfCapacity').value = cls && cls.capacity ? cls.capacity : '';
    $('cfStart').value = cls && cls.startAt ? cls.startAt.slice(0, 16) : '';
    $('cfEnd').value = cls && cls.endAt ? cls.endAt.slice(0, 16) : '';
    $('classFormError').classList.add('hidden');
    $('classModal').classList.remove('hidden');
}
$('newClassBtn').addEventListener('click', () => openClassModal(null));
$('classCancelBtn').addEventListener('click', () => $('classModal').classList.add('hidden'));
$('classSaveBtn').addEventListener('click', async () => {
    const err = $('classFormError');
    err.classList.add('hidden');
    const body = {
        title: $('cfTitle').value,
        subject: $('cfSubject').value,
        description: $('cfDescription').value,
        grade: $('cfGrade').value,
        capacity: $('cfCapacity').value ? Number($('cfCapacity').value) : null,
        startAt: $('cfStart').value || null,
        endAt: $('cfEnd').value || null
    };
    try {
        if (state.editingClassId) {
            await api('/api/classes/' + state.editingClassId, { method: 'PATCH', body: JSON.stringify(body) });
        } else {
            await api('/api/classes', { method: 'POST', body: JSON.stringify(body) });
            toast('کلاس ساخته شد ✅ لینک دعوتش را برای دانش‌آموزها بفرست.');
        }
        $('classModal').classList.add('hidden');
        await loadDashboard();
    } catch (e) {
        err.textContent = e.message;
        err.classList.remove('hidden');
    }
});

// ---------- Student entry ----------
async function prepareInvite() {
    const match = window.location.pathname.match(/^\/class\/(.+)$/);
    if (!match) return;
    state.inviteClassId = decodeURIComponent(match[1]);
    try {
        const data = await api('/api/classes/' + state.inviteClassId + '/public', {}, null);
        const info = $('inviteInfo');
        info.textContent = 'کلاس «' + data.class.title + '»' +
            (data.class.subject ? ' — ' + data.class.subject : '') +
            ' با ' + data.class.teacherName +
            (data.class.active ? '' : ' (این کلاس الان بسته است)');
        info.classList.remove('hidden');
        $('codeLabel').classList.add('hidden');
        showView('studentLogin');
    } catch (e) {
        toast(e.message);
    }
}

$('studentJoinBtn').addEventListener('click', async () => {
    const err = $('studentError');
    err.classList.add('hidden');
    let classId = state.inviteClassId;
    let code = '';
    const raw = $('classCode').value.trim();
    if (!classId && raw) {
        const m = raw.match(/\/class\/([A-Za-z0-9_-]+)/);
        if (m) classId = m[1];
        else code = raw;
    }
    try {
        const data = await api('/api/join', {
            method: 'POST',
            body: JSON.stringify({ name: $('studentName').value, classId, code })
        }, null);
        enterClass(data.class, data.token);
    } catch (e) {
        err.textContent = e.message;
        err.classList.remove('hidden');
    }
});
$('studentName').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('studentJoinBtn').click();
});

// ---------- Classroom ----------
function enterClass(cls, token) {
    leaveClassSocket();
    state.myClass = cls;
    state.myToken = token;
    $('roomTitle').textContent = cls.title;
    $('roomMeta').textContent =
        (cls.subject ? cls.subject + ' — ' : '') + 'معلم: ' + cls.teacherName + ' — کد کلاس: ' + cls.code;
    $('chatBox').innerHTML = '';
    $('fileList').innerHTML = '';
    showView('classroom');
    connectSocket();
}

function leaveClassSocket() {
    turnMicOff();
    if (state.socket) {
        state.socket.disconnect();
        state.socket = null;
    }
}

$('leaveBtn').addEventListener('click', async () => {
    leaveClassSocket();
    state.myClass = null;
    state.me = null;
    if (state.teacherToken) {
        await loadDashboard().catch(() => {});
        showView('dashboard');
    } else {
        showView('landing');
    }
});

function setConn(online) {
    const el = $('connStatus');
    el.textContent = online ? '● وصل' : '● قطع شد، وصل می‌شم…';
    el.classList.toggle('off', !online);
}

function connectSocket() {
    const socket = io({
        auth: { token: state.myToken, classId: state.myClass.id }
    });
    state.socket = socket;

    socket.on('connect', () => setConn(true));
    socket.on('disconnect', () => {
        setConn(false);
        Object.keys(voicePeers).forEach((id) => closePeer(id));
    });
    socket.on('join-error', (text) => {
        toast(text);
        leaveClassSocket();
        showView(state.teacherToken ? 'dashboard' : 'studentLogin');
    });

    socket.on('joined', (data) => {
        state.me = data.you;
        state.myClass = data.class;
        $('chatBox').innerHTML = '';
        data.messages.forEach(addChatMessage);
        $('fileList').innerHTML = '';
        data.files.forEach(addFileItem);
        updateMicUi();
        // After a reconnect the mic stream is still alive: rebuild voice.
        if (micOn && localStream) socket.emit('voice-join');
    });

    socket.on('participants', (people) => {
        state.people = people;
        renderPeople();
    });
    socket.on('chat-message', addChatMessage);
    socket.on('message-deleted', (data) => {
        const el = document.querySelector('[data-msg-id="' + data.id + '"]');
        if (el) el.remove();
    });
    socket.on('file-added', addFileItem);
    socket.on('file-removed', (data) => {
        const el = document.querySelector('[data-file-id="' + data.id + '"]');
        if (el) el.remove();
    });
    socket.on('class-status', (data) => {
        toast(data.active ? 'کلاس باز شد.' : 'معلم کلاس را بست.');
    });
    socket.on('class-deleted', () => {
        toast('این کلاس حذف شد.');
        leaveClassSocket();
        showView(state.teacherToken ? 'dashboard' : 'landing');
    });

    // Speaking permission
    socket.on('speaking-decision', (data) => {
        if (state.me) state.me.canSpeak = data.approved;
        toast(data.approved ? 'معلم اجازه صحبت داد 🎙️' : 'اجازه صحبت داده نشد.');
        if (!data.approved && micOn) turnMicOff();
        updateMicUi();
    });
    socket.on('speaking-denied', () => {
        toast('اول با دکمه «درخواست صحبت» از معلم اجازه بگیر.');
        if (micOn) turnMicOff();
    });
    socket.on('force-mute', () => {
        toast('معلم میکروفنت را بست.');
        turnMicOff();
    });

    // Audio signaling
    socket.on('voice-peers', (peers) => peers.forEach((p) => startCall(p.id, true)));
    socket.on('voice-peer-joined', () => { /* the newcomer calls us */ });
    socket.on('voice-offer', onVoiceOffer);
    socket.on('voice-answer', onVoiceAnswer);
    socket.on('voice-ice', onVoiceIce);
    socket.on('voice-peer-left', (data) => closePeer(data.id));
}

// ---------- People ----------
function renderPeople() {
    const list = $('peopleList');
    list.innerHTML = '';
    $('peopleCount').textContent = '(' + state.people.length + ' نفر)';
    state.people.forEach((person) => {
        const li = document.createElement('li');
        const dot = document.createElement('span');
        dot.className = 'mic-dot' + (person.micOn ? ' on' : '');
        li.appendChild(dot);
        const name = document.createElement('span');
        name.textContent = person.name + (person.role === 'teacher' ? ' (معلم)' : '');
        li.appendChild(name);
        if (person.handRaised) {
            const hand = document.createElement('span');
            hand.className = 'hand';
            hand.textContent = '✋';
            li.appendChild(hand);
        }
        // Teacher controls for a student who asked to speak / is speaking
        if (state.me && state.me.role === 'teacher' && person.role === 'student') {
            const box = document.createElement('span');
            box.className = 'spacer';
            if (person.handRaised && !person.canSpeak) {
                const ok = document.createElement('button');
                ok.className = 'btn btn-sm btn-primary';
                ok.textContent = 'اجازه صحبت';
                ok.addEventListener('click', () =>
                    state.socket.emit('speaking-decision', { id: person.id, approved: true }));
                const no = document.createElement('button');
                no.className = 'btn btn-sm btn-ghost';
                no.textContent = 'رد';
                no.addEventListener('click', () =>
                    state.socket.emit('speaking-decision', { id: person.id, approved: false }));
                box.appendChild(ok);
                box.appendChild(no);
            }
            if (person.micOn) {
                const mute = document.createElement('button');
                mute.className = 'btn btn-sm btn-danger-ghost';
                mute.textContent = 'بستن میکروفن';
                mute.addEventListener('click', () => state.socket.emit('mute-participant', person.id));
                box.appendChild(mute);
            }
            if (box.children.length) li.appendChild(box);
        }
        list.appendChild(li);
    });
}

// ---------- Chat ----------
function addChatMessage(msg) {
    const box = $('chatBox');
    const p = document.createElement('p');
    p.className = 'msg';
    p.dataset.msgId = msg.id;
    const who = document.createElement('span');
    who.className = 'who';
    who.textContent = msg.name + ' ';
    p.appendChild(who);
    const role = document.createElement('span');
    role.className = 'role';
    role.textContent = msg.role === 'teacher' ? 'معلم' : 'دانش‌آموز';
    p.appendChild(role);
    const time = document.createElement('span');
    time.className = 'time';
    time.textContent = ' ' + new Date(msg.at).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }) + ' ';
    p.appendChild(time);
    if (state.me && state.me.role === 'teacher') {
        const del = document.createElement('button');
        del.className = 'del';
        del.textContent = 'حذف';
        del.addEventListener('click', () => state.socket.emit('delete-message', msg.id));
        p.appendChild(del);
    }
    const text = document.createElement('span');
    text.textContent = msg.text;
    p.appendChild(document.createElement('br'));
    p.appendChild(text);
    box.appendChild(p);
    box.scrollTop = box.scrollHeight;
}

function sendChat() {
    const input = $('chatText');
    const text = input.value.trim();
    if (!text || !state.socket) return;
    state.socket.emit('chat-message', text);
    input.value = '';
}
$('sendBtn').addEventListener('click', sendChat);
$('chatText').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendChat();
});

// ---------- Files ----------
function formatSize(bytes) {
    if (bytes < 1024) return bytes + ' بایت';
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' کیلوبایت';
    return (bytes / (1024 * 1024)).toFixed(1) + ' مگابایت';
}
function fileUrl(file, inline) {
    return '/api/classes/' + state.myClass.id + '/files/' + file.id +
        '/download?token=' + encodeURIComponent(state.myToken) + (inline ? '&inline=1' : '');
}

function addFileItem(file) {
    if (document.querySelector('[data-file-id="' + file.id + '"]')) return;
    const li = document.createElement('li');
    li.dataset.fileId = file.id;
    const name = document.createElement('div');
    name.className = 'fname';
    name.textContent = '📄 ' + file.name;
    li.appendChild(name);
    const meta = document.createElement('div');
    meta.className = 'fmeta';
    meta.textContent = formatSize(file.size) + ' — فرستنده: ' + file.uploader +
        ' — ' + new Date(file.uploadedAt).toLocaleString('fa-IR');
    li.appendChild(meta);
    const actions = document.createElement('div');
    actions.className = 'factions';
    if (['pdf', 'jpg', 'jpeg', 'png', 'webp'].includes(file.ext)) {
        const view = document.createElement('button');
        view.className = 'btn btn-sm btn-outline';
        view.textContent = 'پیش‌نمایش';
        view.addEventListener('click', () => previewFile(file));
        actions.appendChild(view);
    }
    const download = document.createElement('a');
    download.className = 'btn btn-sm btn-primary';
    download.textContent = 'دانلود';
    download.href = fileUrl(file, false);
    download.setAttribute('download', file.name);
    actions.appendChild(download);
    if (state.me && (state.me.role === 'teacher' || file.uploader === state.me.name)) {
        const del = document.createElement('button');
        del.className = 'btn btn-sm btn-danger-ghost';
        del.textContent = 'حذف';
        del.addEventListener('click', async () => {
            if (!confirm('فایل «' + file.name + '» حذف شود؟')) return;
            try {
                await api('/api/classes/' + state.myClass.id + '/files/' + file.id,
                    { method: 'DELETE' }, state.myToken);
            } catch (e) { toast(e.message); }
        });
        actions.appendChild(del);
    }
    li.appendChild(actions);
    $('fileList').prepend(li);
}

function previewFile(file) {
    $('previewTitle').textContent = file.name;
    const body = $('previewBody');
    body.innerHTML = '';
    if (file.ext === 'pdf') {
        const frame = document.createElement('iframe');
        frame.src = fileUrl(file, true);
        body.appendChild(frame);
    } else {
        const img = document.createElement('img');
        img.src = fileUrl(file, true);
        img.alt = file.name;
        body.appendChild(img);
    }
    $('previewModal').classList.remove('hidden');
}
$('previewClose').addEventListener('click', () => $('previewModal').classList.add('hidden'));
$('previewModal').addEventListener('click', (e) => {
    if (e.target === $('previewModal')) $('previewModal').classList.add('hidden');
});

function uploadFile(file) {
    if (!file || !state.myClass) return;
    const form = new FormData();
    form.append('file', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/classes/' + state.myClass.id + '/files');
    xhr.setRequestHeader('Authorization', 'Bearer ' + state.myToken);
    const wrap = $('uploadProgress');
    const bar = $('uploadBar');
    wrap.classList.remove('hidden');
    bar.style.width = '0';
    xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) bar.style.width = Math.round((e.loaded / e.total) * 100) + '%';
    };
    xhr.onload = () => {
        wrap.classList.add('hidden');
        if (xhr.status >= 200 && xhr.status < 300) {
            toast('فایل آپلود شد ✅');
        } else {
            let msg = 'آپلود فایل انجام نشد.';
            try { msg = JSON.parse(xhr.responseText).error || msg; } catch (e) { /* keep default */ }
            toast(msg);
        }
    };
    xhr.onerror = () => {
        wrap.classList.add('hidden');
        toast('آپلود فایل انجام نشد.');
    };
    xhr.send(form);
}

const dropZone = $('dropZone');
dropZone.addEventListener('click', () => $('fileInput').click());
$('fileInput').addEventListener('change', (e) => {
    uploadFile(e.target.files[0]);
    e.target.value = '';
});
['dragenter', 'dragover'].forEach((ev) => dropZone.addEventListener(ev, (e) => {
    e.preventDefault();
    dropZone.classList.add('drag');
}));
['dragleave', 'drop'].forEach((ev) => dropZone.addEventListener(ev, (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag');
}));
dropZone.addEventListener('drop', (e) => uploadFile(e.dataTransfer.files[0]));

// ---------- Audio (WebRTC mesh, audio only, never recorded) ----------
const voicePeers = {}; // socket id -> RTCPeerConnection
const audioEls = {}; // socket id -> <audio>
let localStream = null;
let micOn = false;
let handRaised = false;

function updateMicUi() {
    const btn = $('micBtn');
    btn.textContent = micOn ? '🎙️ میکروفن روشن است' : '🎙️ میکروفن خاموش';
    btn.classList.toggle('on', micOn);
    btn.classList.toggle('off', !micOn);
    const isStudent = state.me && state.me.role === 'student';
    $('handBtn').classList.toggle('hidden', !isStudent);
    $('handBtn').textContent = handRaised ? '✋ درخواست فرستاده شد' : '✋ درخواست صحبت';
    $('micHint').textContent = isStudent && state.me && !state.me.canSpeak
        ? 'برای صحبت کردن، اول از معلم اجازه بگیر.'
        : 'صدا فقط زنده پخش می‌شود و هیچ‌جا ذخیره نمی‌شود.';
}

$('handBtn').addEventListener('click', () => {
    handRaised = !handRaised;
    if (state.socket) state.socket.emit('raise-hand', handRaised);
    updateMicUi();
    if (handRaised) toast('درخواست صحبت برای معلم فرستاده شد ✋');
});

$('micBtn').addEventListener('click', async () => {
    if (micOn) { turnMicOff(); return; }
    if (state.me && state.me.role === 'student' && !state.me.canSpeak) {
        toast('اول با دکمه «درخواست صحبت» از معلم اجازه بگیر.');
        return;
    }
    try {
        localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        micOn = true;
        handRaised = false;
        // If a call with the other side already exists (it called us
        // while our mic was off), add the new mic track to it first —
        // otherwise the other side keeps hearing nothing.
        await addLocalTracksToPeers();
        if (state.socket) state.socket.emit('voice-join');
        updateMicUi();
    } catch (e) {
        toast('میکروفن در دسترس نیست. دسترسی مرورگر را بررسی کن.');
    }
});

function turnMicOff() {
    if (!micOn && !localStream) return;
    micOn = false;
    if (localStream) {
        localStream.getTracks().forEach((track) => track.stop());
        localStream = null;
    }
    if (state.socket) {
        state.socket.emit('voice-leave');
        state.socket.emit('voice-mic', false);
    }
    Object.keys(voicePeers).forEach((id) => closePeer(id));
    updateMicUi();
}

function closePeer(id) {
    if (voicePeers[id]) {
        voicePeers[id].close();
        delete voicePeers[id];
    }
    if (audioEls[id]) {
        audioEls[id].remove();
        delete audioEls[id];
    }
}

async function addLocalTracksToPeers() {
    if (!localStream) return;
    for (const id of Object.keys(voicePeers)) {
        const pc = voicePeers[id];
        if (!pc || pc.signalingState === 'closed') continue;
        let added = false;
        localStream.getTracks().forEach((track) => {
            if (!pc.getSenders().some((sender) => sender.track === track)) {
                pc.addTrack(track, localStream);
                added = true;
            }
        });
        if (!added) continue;
        try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            state.socket.emit('voice-offer', { to: id, offer });
        } catch (e) { /* the peer will call us again on its next voice-join */ }
    }
}

async function startCall(peerId, initiator) {
    if (voicePeers[peerId]) {
        if (voicePeers[peerId].signalingState === 'closed') closePeer(peerId);
        else return;
    }
    const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
    });
    voicePeers[peerId] = pc;
    if (localStream) {
        localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
    }
    pc.onicecandidate = (event) => {
        if (event.candidate && state.socket) {
            state.socket.emit('voice-ice', { to: peerId, candidate: event.candidate });
        }
    };
    pc.ontrack = (event) => {
        let audio = audioEls[peerId];
        if (!audio) {
            audio = document.createElement('audio');
            audio.autoplay = true;
            audio.playsInline = true;
            document.body.appendChild(audio);
            audioEls[peerId] = audio;
        }
        audio.srcObject = event.streams[0];
    };
    if (initiator) {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        state.socket.emit('voice-offer', { to: peerId, offer });
    }
}

async function onVoiceOffer(data) {
    try {
        const old = voicePeers[data.from];
        if (old && old.signalingState !== 'stable') closePeer(data.from);
        await startCall(data.from, false);
        const pc = voicePeers[data.from];
        if (!pc) return;
        await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        state.socket.emit('voice-answer', { to: data.from, answer });
    } catch (e) { /* one failed handshake: the next voice-join retries */ }
}
async function onVoiceAnswer(data) {
    const pc = voicePeers[data.from];
    if (!pc) return;
    try {
        await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
    } catch (e) { /* stale answer */ }
}
async function onVoiceIce(data) {
    const pc = voicePeers[data.from];
    if (!pc || !data.candidate) return;
    try {
        await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
    } catch (e) { /* late candidate */ }
}

prepareInvite();

import json
import os
import time
import random
import string
from flask import Flask, request, jsonify, send_from_directory

app = Flask(__name__, static_folder='public', static_url_path='')

_DEFAULT_DATA = os.path.join(os.path.dirname(__file__), 'data')
DATA = os.environ.get('DATA_DIR', _DEFAULT_DATA)
os.makedirs(DATA, exist_ok=True)

# При первом запуске с Volume — скопировать дефолтные файлы если их ещё нет
if DATA != _DEFAULT_DATA:
    import shutil
    for _fname in ('staff.json', 'config.json', 'groups.json', 'sessions.json', 'comments.json'):
        _dest = os.path.join(DATA, _fname)
        _src  = os.path.join(_DEFAULT_DATA, _fname)
        if not os.path.exists(_dest) and os.path.exists(_src):
            shutil.copy2(_src, _dest)


def uid():
    ts = int(time.time() * 1000)
    rand = ''.join(random.choices(string.ascii_lowercase + string.digits, k=5))
    return f"{ts}{rand}"


def read(filename):
    path = os.path.join(DATA, filename)
    if not os.path.exists(path):
        return [] if filename != 'config.json' else {}
    with open(path, 'r', encoding='utf-8') as f:
        return json.load(f)


def write(filename, data):
    path = os.path.join(DATA, filename)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def safe_member(m):
    return {k: v for k, v in m.items() if k != 'password'}


# ── Serve SPA ─────────────────────────────────────────────────────────────
@app.route('/')
def index():
    return send_from_directory('public', 'index.html')


# ── Auth ──────────────────────────────────────────────────────────────────
@app.route('/api/register', methods=['POST'])
def register():
    data = request.json
    role = data.get('role')
    name = data.get('name', '').strip()
    password = data.get('password', '')

    if not name or not password:
        return jsonify({'ok': False, 'error': 'Заполните все поля'}), 400
    if role not in ('engineer', 'coach'):
        return jsonify({'ok': False, 'error': 'Недопустимая роль'}), 400

    staff = read('staff.json')
    if any(m['name'].lower() == name.lower() and m['role'] == role for m in staff):
        return jsonify({'ok': False, 'error': 'Пользователь с таким именем уже зарегистрирован'}), 409

    config = read('config.json')
    default_rate = config.get('defaultRateEngineer', 5000) if role == 'engineer' else config.get('defaultRateCoach', 7000)
    phone = data.get('phone', '').strip()
    member = {'id': uid(), 'name': name, 'role': role, 'ratePerSession': default_rate, 'phone': phone, 'password': password}
    staff.append(member)
    write('staff.json', staff)
    return jsonify({'ok': True, 'user': safe_member(member)})


@app.route('/api/login', methods=['POST'])
def login():
    data = request.json
    role = data.get('role')
    password = data.get('password', '')
    config = read('config.json')

    if role == 'admin':
        if password == config.get('adminPassword', 'admin'):
            return jsonify({'ok': True, 'user': {'role': 'admin', 'name': 'Руководитель'}})
        return jsonify({'ok': False, 'error': 'Неверный пароль'}), 401

    staff = read('staff.json')
    name = data.get('name', '').strip()
    member = next((m for m in staff if m['name'].lower() == name.lower() and m['role'] == role), None)
    if not member:
        return jsonify({'ok': False, 'error': 'Неверное имя или пароль'}), 401
    if member.get('password', '1234') != password:
        return jsonify({'ok': False, 'error': 'Неверное имя или пароль'}), 401

    return jsonify({'ok': True, 'user': safe_member(member)})


# ── Config ────────────────────────────────────────────────────────────────
@app.route('/api/config', methods=['GET'])
def get_config():
    config = read('config.json')
    return jsonify({'whatsappNumber': config.get('whatsappNumber', '')})


@app.route('/api/config', methods=['PUT'])
def update_config():
    config = read('config.json')
    body = request.json
    if 'whatsappNumber' in body:
        config['whatsappNumber'] = body['whatsappNumber']
    if 'adminPassword' in body and body['adminPassword']:
        config['adminPassword'] = body['adminPassword']
    write('config.json', config)
    return jsonify({'ok': True})


# ── Staff ─────────────────────────────────────────────────────────────────
@app.route('/api/staff', methods=['GET'])
def get_staff():
    return jsonify([safe_member(m) for m in read('staff.json')])


@app.route('/api/staff', methods=['POST'])
def create_staff():
    staff = read('staff.json')
    member = {'id': uid(), 'password': '1234', **request.json}
    staff.append(member)
    write('staff.json', staff)
    return jsonify(safe_member(member))


@app.route('/api/staff/<sid>', methods=['PUT'])
def update_staff(sid):
    staff = read('staff.json')
    for i, m in enumerate(staff):
        if m['id'] == sid:
            staff[i] = {**m, **request.json}
            write('staff.json', staff)
            return jsonify(safe_member(staff[i]))
    return jsonify({'error': 'not found'}), 404


@app.route('/api/staff/<sid>', methods=['DELETE'])
def delete_staff(sid):
    write('staff.json', [m for m in read('staff.json') if m['id'] != sid])
    return jsonify({'ok': True})


# ── Groups ────────────────────────────────────────────────────────────────
@app.route('/api/groups', methods=['GET'])
def get_groups():
    return jsonify(read('groups.json'))


@app.route('/api/groups', methods=['POST'])
def create_group():
    groups = read('groups.json')
    group = {'id': uid(), **request.json}
    groups.append(group)
    write('groups.json', groups)
    return jsonify(group)


@app.route('/api/groups/<gid>', methods=['PUT'])
def update_group(gid):
    groups = read('groups.json')
    for i, g in enumerate(groups):
        if g['id'] == gid:
            groups[i] = {**g, **request.json}
            write('groups.json', groups)
            return jsonify(groups[i])
    return jsonify({'error': 'not found'}), 404


@app.route('/api/groups/<gid>', methods=['DELETE'])
def delete_group(gid):
    write('groups.json', [g for g in read('groups.json') if g['id'] != gid])
    return jsonify({'ok': True})


# ── Sessions ──────────────────────────────────────────────────────────────
@app.route('/api/sessions', methods=['GET'])
def get_sessions():
    sessions = read('sessions.json')
    staff_id = request.args.get('staffId')
    month = request.args.get('month')
    if staff_id:
        sessions = [s for s in sessions if staff_id in s.get('staffIds', [])]
    if month:
        sessions = [s for s in sessions if s['date'].startswith(month)]
    sessions.sort(key=lambda s: s['date'] + s.get('startTime', ''))
    return jsonify(sessions)


@app.route('/api/sessions', methods=['POST'])
def create_session():
    sessions = read('sessions.json')
    session = {'id': uid(), 'status': 'scheduled', **request.json}
    sessions.append(session)
    write('sessions.json', sessions)
    return jsonify(session)


@app.route('/api/sessions/<sid>', methods=['PUT'])
def update_session(sid):
    sessions = read('sessions.json')
    for i, s in enumerate(sessions):
        if s['id'] == sid:
            sessions[i] = {**s, **request.json}
            write('sessions.json', sessions)
            return jsonify(sessions[i])
    return jsonify({'error': 'not found'}), 404


@app.route('/api/sessions/<sid>', methods=['DELETE'])
def delete_session(sid):
    write('sessions.json', [s for s in read('sessions.json') if s['id'] != sid])
    return jsonify({'ok': True})


# ── Comments ──────────────────────────────────────────────────────────────
@app.route('/api/comments', methods=['GET'])
def get_comments():
    comments = read('comments.json')
    session_id = request.args.get('sessionId')
    staff_id = request.args.get('staffId')
    if session_id:
        comments = [c for c in comments if c['sessionId'] == session_id]
    if staff_id:
        comments = [c for c in comments if c['staffId'] == staff_id]
    return jsonify(comments)


@app.route('/api/comments', methods=['POST'])
def create_comment():
    from datetime import datetime, timezone
    comments = read('comments.json')
    comment = {
        'id': uid(),
        'timestamp': datetime.now(timezone.utc).isoformat(),
        'resolved': False,
        'adminReply': None,
        **request.json
    }
    comments.append(comment)
    write('comments.json', comments)
    return jsonify(comment)


@app.route('/api/comments/<cid>', methods=['PUT'])
def update_comment(cid):
    comments = read('comments.json')
    for i, c in enumerate(comments):
        if c['id'] == cid:
            comments[i] = {**c, **request.json}
            write('comments.json', comments)
            return jsonify(comments[i])
    return jsonify({'error': 'not found'}), 404


@app.route('/api/comments/<cid>', methods=['DELETE'])
def delete_comment(cid):
    write('comments.json', [c for c in read('comments.json') if c['id'] != cid])
    return jsonify({'ok': True})


# ── Salary report ─────────────────────────────────────────────────────────
@app.route('/api/report', methods=['GET'])
def get_report():
    month = request.args.get('month')
    staff = read('staff.json')
    sessions = read('sessions.json')

    if month:
        sessions = [s for s in sessions if s['date'].startswith(month)]

    report = []
    for member in staff:
        my_sessions = [s for s in sessions if member['id'] in s.get('staffIds', [])]
        total = len(my_sessions) * member.get('ratePerSession', 0)
        report.append({
            'staff': safe_member(member),
            'sessions': my_sessions,
            'totalSessions': len(my_sessions),
            'totalEarnings': total
        })

    grand_total = sum(r['totalEarnings'] for r in report)
    return jsonify({'month': month, 'report': report, 'grandTotal': grand_total})


@app.route('/health')
def health():
    return jsonify({'ok': True})


def _start_keep_alive():
    import threading, urllib.request
    port = int(os.environ.get('PORT', 3001))
    def loop():
        while True:
            time.sleep(4 * 60)
            try:
                urllib.request.urlopen(f'http://localhost:{port}/health', timeout=5)
            except Exception:
                pass
    threading.Thread(target=loop, daemon=True).start()

_start_keep_alive()

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 3001))
    print(f'\n🚀 Tabletime запущен: http://localhost:{port}\n')
    app.run(host='0.0.0.0', port=port, debug=False)

-- Cloudflare D1 콘솔에 전체를 붙여 넣고 실행
-- (교사 화면의 [표 만들기] 버튼으로도 같은 작업 가능)

CREATE TABLE IF NOT EXISTS units (
  id TEXT PRIMARY KEY, subject TEXT, grade TEXT, title TEXT, standards TEXT, ord INTEGER DEFAULT 0);

CREATE TABLE IF NOT EXISTS lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT, unit_id TEXT, no INTEGER, title TEXT, open INTEGER DEFAULT 0);

CREATE TABLE IF NOT EXISTS types (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lesson_id INTEGER, ord INTEGER, title TEXT, key TEXT, prereq TEXT);

CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, type_id INTEGER, level INTEGER, kind TEXT, body TEXT);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY, pin_hash TEXT, salt TEXT, fails INTEGER DEFAULT 0);

CREATE TABLE IF NOT EXISTS progress (
  student_id INTEGER, type_id INTEGER, level INTEGER, status TEXT DEFAULT 'doing',
  drops INTEGER DEFAULT 0, count INTEGER DEFAULT 0, twin_of INTEGER DEFAULT 0, streak INTEGER DEFAULT 0,
  mode TEXT DEFAULT 'main', pre_type INTEGER DEFAULT 0, pre_n INTEGER DEFAULT 0, pre_ok INTEGER DEFAULT 0,
  pre_used INTEGER DEFAULT 0, note TEXT DEFAULT '',
  PRIMARY KEY (student_id, type_id));

CREATE TABLE IF NOT EXISTS responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, student_id INTEGER, type_id INTEGER, item_id INTEGER,
  level INTEGER, is_twin INTEGER DEFAULT 0, pre INTEGER DEFAULT 0, vars TEXT, figure TEXT, prompt TEXT, choices TEXT, unit TEXT,
  correct_answer TEXT, answer TEXT, correct INTEGER, tag TEXT,
  issued_at TEXT, answered_at TEXT);

CREATE INDEX IF NOT EXISTS idx_resp_student ON responses (student_id, type_id);

CREATE INDEX IF NOT EXISTS idx_items_type ON items (type_id);

-- 설정
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT);

-- 학급 (id = 학년*100+반), 학급별로 열린 차시
CREATE TABLE IF NOT EXISTS classes (id INTEGER PRIMARY KEY, size INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS lesson_open (lesson_id INTEGER, class_id INTEGER, PRIMARY KEY (lesson_id, class_id));
CREATE INDEX IF NOT EXISTS idx_resp_type ON responses (type_id, student_id);
CREATE INDEX IF NOT EXISTS idx_prog_type ON progress (type_id);

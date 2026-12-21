// D1 데이터베이스 표. schema.sql 과 같은 내용 (교사 화면의 [표 만들기] 버튼이 이 목록을 실행).
export const SCHEMA = [
  // 단원
  `CREATE TABLE IF NOT EXISTS units (
     id TEXT PRIMARY KEY, subject TEXT, grade TEXT, title TEXT, standards TEXT, ord INTEGER DEFAULT 0)`,
  // 차시 (open 칸은 쓰지 않음. 열림은 lesson_open 표에서 학급별로)
  `CREATE TABLE IF NOT EXISTS lessons (
     id INTEGER PRIMARY KEY AUTOINCREMENT, unit_id TEXT, no INTEGER, title TEXT, open INTEGER DEFAULT 0)`,
  // 유형 (key: 다른 단원에서 이 유형을 가리킬 때 쓰는 영문 이름, prereq: 선수 유형 목록 JSON)
  `CREATE TABLE IF NOT EXISTS types (
     id INTEGER PRIMARY KEY AUTOINCREMENT, lesson_id INTEGER, ord INTEGER, title TEXT, key TEXT, prereq TEXT)`,
  // 문항 (level: 1하 2중 3상, kind: var 변수형 / fixed 고정형, body: 문제·정답·오개념이 든 JSON)
  `CREATE TABLE IF NOT EXISTS items (
     id INTEGER PRIMARY KEY AUTOINCREMENT, type_id INTEGER, level INTEGER, kind TEXT, body TEXT)`,
  // 학생 (id = 학년*10000+반*100+번호, 예: 2학년 9반 5번 = 20905. 이름은 저장하지 않음)
  `CREATE TABLE IF NOT EXISTS students (
     id INTEGER PRIMARY KEY, pin_hash TEXT, salt TEXT, fails INTEGER DEFAULT 0)`,
  // 유형별 진행 상태 (status: doing 진행 / done 완료 / help 도움 필요)
  // mode: main 본 문제 / pre 준비 문제(선수 유형) 푸는 중, note: prereq 선수학습 결손 / concept 본 차시 개념 / checked 준비 문제 통과
  `CREATE TABLE IF NOT EXISTS progress (
     student_id INTEGER, type_id INTEGER, level INTEGER, status TEXT DEFAULT 'doing',
     drops INTEGER DEFAULT 0, count INTEGER DEFAULT 0, twin_of INTEGER DEFAULT 0, streak INTEGER DEFAULT 0,
     mode TEXT DEFAULT 'main', pre_type INTEGER DEFAULT 0, pre_n INTEGER DEFAULT 0, pre_ok INTEGER DEFAULT 0,
     pre_used INTEGER DEFAULT 0, note TEXT DEFAULT '',
     PRIMARY KEY (student_id, type_id))`,
  // 응답 기록 (문제를 낼 때 한 줄 생기고, 답을 내면 채워짐)
  `CREATE TABLE IF NOT EXISTS responses (
     id INTEGER PRIMARY KEY AUTOINCREMENT, student_id INTEGER, type_id INTEGER, item_id INTEGER,
     level INTEGER, is_twin INTEGER DEFAULT 0, pre INTEGER DEFAULT 0, vars TEXT, figure TEXT, prompt TEXT, choices TEXT, unit TEXT,
     correct_answer TEXT, answer TEXT, correct INTEGER, tag TEXT,
     issued_at TEXT, answered_at TEXT)`,
  // 설정 (교사 암호 해시 등)
  `CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_resp_student ON responses (student_id, type_id)`,
  // 학급 (id = 학년*100+반, 예: 2학년 9반 = 209)
  `CREATE TABLE IF NOT EXISTS classes (id INTEGER PRIMARY KEY, size INTEGER DEFAULT 0)`,
  // 학급별로 열린 차시 (줄이 있으면 그 반에 열림)
  `CREATE TABLE IF NOT EXISTS lesson_open (lesson_id INTEGER, class_id INTEGER, PRIMARY KEY (lesson_id, class_id))`,
  `CREATE INDEX IF NOT EXISTS idx_resp_type ON responses (type_id, student_id)`,
  `CREATE INDEX IF NOT EXISTS idx_prog_type ON progress (type_id)`,
  `CREATE INDEX IF NOT EXISTS idx_items_type ON items (type_id)`,
];

// 이전 판으로 만든 표에 새 칸 추가 (이미 있으면 넘어감)
export const MIGRATE = [
  `ALTER TABLE progress ADD COLUMN streak INTEGER DEFAULT 0`,
  `ALTER TABLE progress ADD COLUMN mode TEXT DEFAULT 'main'`,
  `ALTER TABLE progress ADD COLUMN pre_type INTEGER DEFAULT 0`,
  `ALTER TABLE progress ADD COLUMN pre_n INTEGER DEFAULT 0`,
  `ALTER TABLE progress ADD COLUMN pre_ok INTEGER DEFAULT 0`,
  `ALTER TABLE progress ADD COLUMN pre_used INTEGER DEFAULT 0`,
  `ALTER TABLE progress ADD COLUMN note TEXT DEFAULT ''`,
  `ALTER TABLE types ADD COLUMN key TEXT`,
  `ALTER TABLE types ADD COLUMN prereq TEXT`,
  `ALTER TABLE responses ADD COLUMN pre INTEGER DEFAULT 0`,
  `ALTER TABLE responses ADD COLUMN figure TEXT`,
];

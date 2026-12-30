import { z } from 'zod';
import { audit, body, createApp, fail, insertRows, limit, type Board, type Ctx } from './core.ts';
import { CREDITS, checkBallot, risk, tally, type Votes } from './domain.ts';

type Sector = { id: string; name: string; amount: number };
type Project = { id: number; sector: string; name: string; cost: number; spent: number; progress: number };
const RISK = { fine: 'منتظم', watch: 'يحتاج متابعة', high: 'الصرف يسبق الإنجاز' } as const;

// Amounts are in millions of dinars, for an invented province
const app = createApp({
  tables: ['projects', 'ballots', 'sectors'],
  seed: ({ DB }) => {
    const sectors: [string, string, number][] = [['edu', 'التعليم', 96_000], ['health', 'الصحة', 84_000], ['roads', 'الطرق', 61_000], ['water', 'الماء والمجاري', 52_000], ['power', 'الكهرباء', 47_000], ['green', 'البيئة والحدائق', 18_000], ['culture', 'الثقافة والشباب', 12_000]];
    const projects: [string, string, number, number, number][] = [
      ['edu', 'بناء 12 مدرسة ابتدائية', 38_000, 21_000, 58], ['edu', 'مختبرات حاسوب للثانويات', 9_500, 8_100, 45], ['edu', 'ترميم المكتبات المدرسية', 4_200, 4_000, 97], ['health', 'توسعة المستشفى العام', 41_000, 16_000, 38], ['health', 'خمس سيارات إسعاف مجهزة', 3_600, 3_600, 100], ['health', 'مركز غسيل الكلى', 14_000, 9_800, 57],
      ['roads', 'مجسر المدخل الشمالي', 27_000, 13_500, 52], ['roads', 'إنارة الشوارع بالطاقة الشمسية', 8_800, 2_300, 31], ['water', 'محطة تصفية جديدة', 33_000, 19_000, 60], ['water', 'استبدال الأنابيب القديمة', 12_000, 9_900, 51], ['power', 'محطة شمسية 20 ميغاواط', 29_000, 11_000, 40], ['green', 'حزام أخضر حول المدينة', 7_400, 2_900, 42], ['culture', 'بيت الشباب والمسرح', 6_100, 1_200, 18]];
    const ballots = Array.from({ length: 64 }, (_, i) => {
      const a = sectors[i % 7]![0], b = sectors[(i * 3 + 1) % 7]![0], d = sectors[(i * i + 2) % 4]![0];
      return [`sample-${i}`, JSON.stringify({ [a]: 3 + (i % 3), [b]: 2 + (i % 4), [d]: 5 }), 0];
    });
    return [
      insertRows(DB, 'sectors', ['id', 'name', 'amount', 'sort'], sectors.map((s, i) => [...s, i])),
      insertRows(DB, 'projects', ['sector', 'name', 'cost', 'spent', 'progress'], projects),
      insertRows(DB, 'ballots', ['owner', 'votes', 'updated_at'], ballots)];
  },
});

const sectors = async (c: Ctx) => (await c.env.DB.prepare('SELECT id, name, amount FROM sectors ORDER BY sort').all<Sector>()).results;
async function results(c: Ctx, ids: string[]) {
  const { results } = await c.env.DB.prepare('SELECT votes FROM ballots ORDER BY updated_at DESC LIMIT 5000').all<{ votes: string }>();
  return { ballots: results.length, sectors: tally(results.map(r => JSON.parse(r.votes) as Votes), ids) };
}

app.get('/budget', async c => {
  const list = await sectors(c), ids = list.map(s => s.id);
  const [projects, tallied, mine] = await Promise.all([
    c.env.DB.prepare('SELECT id, sector, name, cost, spent, progress FROM projects LIMIT 300').all<Project>(), results(c, ids),
    c.env.DB.prepare('SELECT votes FROM ballots WHERE owner = ?').bind(c.get('owner')).first<{ votes: string }>()]);
  return c.json({
    credits: CREDITS, total: list.reduce((n, s) => n + s.amount, 0), sectors: list, tally: tallied, mine: mine ? JSON.parse(mine.votes) as Votes : null,
    projects: projects.results.map(p => ({ ...p, risk: risk(p), riskLabel: RISK[risk(p)] })),
  });
});

/** One ballot per visitor; voting again replaces it */
app.put('/ballot', async c => {
  await limit(c, 'ballot', 20, 600);
  const { votes } = await body(c, z.object({ votes: z.record(z.string().max(20), z.number()) }));
  const ids = (await sectors(c)).map(s => s.id);
  const problem = checkBallot(votes, ids);
  if (problem) fail(400, problem);
  await c.env.DB.prepare('INSERT INTO ballots (owner, votes, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT (owner) DO UPDATE SET votes = ?2, updated_at = ?3').bind(c.get('owner'), JSON.stringify(votes), Date.now()).run();
  await audit(c, 'تسجيل ورقة تصويت', 'سرّي', 'public');
  return c.json(await results(c, ids));
});

app.get('/projects.csv', async c => {
  const { results } = await c.env.DB.prepare('SELECT projects.name, sectors.name AS sector, cost, spent, progress FROM projects JOIN sectors ON sectors.id = sector LIMIT 1000').all<Record<string, string | number>>();
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', 'attachment; filename="projects.csv"');
  return c.body('\uFEFF' + ['المشروع,القطاع,الكلفة,المصروف,الإنجاز', ...results.map(r => Object.values(r).map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\r\n'));
});

app.get('/staff/board', async c => {
  const { results } = await c.env.DB.prepare('SELECT projects.id, projects.name, sectors.name AS sector, cost, spent, progress FROM projects JOIN sectors ON sectors.id = sector LIMIT 300').all<Project>();
  const order = { high: 0, watch: 1, fine: 2 };
  const rows = results.map(p => ({ ...p, risk: risk(p) })).sort((a, b) => order[a.risk] - order[b.risk]);
  return c.json<Board>({
    stats: [{ label: 'مشروع', value: rows.length }, { label: 'الصرف يسبق الإنجاز', value: rows.filter(p => p.risk === 'high').length }, { label: 'مليون دينار صُرفت', value: rows.reduce((n, p) => n + p.spent, 0) }],
    columns: ['المشروع', 'القطاع', 'الكلفة', 'المصروف', 'الإنجاز', 'التقييم'],
    rows: rows.map(p => ({
      cells: [p.name, p.sector, p.cost, p.spent, `${p.progress}%`, RISK[p.risk]], tone: ({ high: 'bad', watch: 'warn', fine: 'good' } as const)[p.risk],
      actions: [...(p.progress < 100 ? [{ label: 'إنجاز +5%', path: `/staff/projects/${p.id}/progress` }] : []), ...(p.spent < p.cost && p.risk !== 'high' ? [{ label: 'اصرف دفعة 5%', path: `/staff/projects/${p.id}/pay` }] : [])],
    })),
  });
});
app.post('/staff/projects/:id/:step{progress|pay}', async c => {
  const id = Number(c.req.param('id')), pay = c.req.param('step') === 'pay';
  const p = await c.env.DB.prepare('SELECT id, sector, name, cost, spent, progress FROM projects WHERE id = ?').bind(id).first<Project>();
  if (!p) return fail(404, 'المشروع غير موجود');
  if (pay && risk(p) === 'high') fail(409, 'الصرف متوقف: المدفوع يسبق الإنجاز');
  const next = pay ? Math.min(p.cost, p.spent + Math.round(p.cost * 0.05)) : Math.min(100, p.progress + 5);
  // Written only if nobody changed the figure since it was read
  const done = await c.env.DB.prepare(pay ? 'UPDATE projects SET spent = ? WHERE id = ? AND spent = ?' : 'UPDATE projects SET progress = ? WHERE id = ? AND progress = ?').bind(next, id, pay ? p.spent : p.progress).run();
  if (!done.meta.changes) fail(409, 'عدّل موظف آخر هذا المشروع، أعد المحاولة');
  await audit(c, pay ? 'صرف دفعة' : 'تحديث إنجاز', String(id));
  return c.json({ ok: true });
});

export default app;

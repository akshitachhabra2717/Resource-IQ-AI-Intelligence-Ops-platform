const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'are', 'was',
  'were', 'not', 'but', 'you', 'your', 'can', 'will', 'has', 'had', 'been',
  'into', 'about', 'after', 'before', 'when', 'where', 'what', 'which', 'how',
  'all', 'any', 'our', 'their', 'there', 'they', 'them', 'then', 'than', 'also',
  'more', 'some', 'such', 'only', 'over', 'very', 'just', 'like', 'need', 'needs',
  'unable', 'issue', 'problem', 'request', 'help', 'please', 'team',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function buildTfVector(tokens: string[]): Map<string, number> {
  const tf = new Map<string, number>();
  for (const token of tokens) {
    tf.set(token, (tf.get(token) ?? 0) + 1);
  }
  return tf;
}

export function computeTfIdfCosine(
  queryText: string,
  documents: Array<{ id: number; text: string }>,
): Array<{ id: number; score: number }> {
  if (documents.length === 0) return [];

  const queryTokens = tokenize(queryText);
  if (queryTokens.length === 0) return documents.map((d) => ({ id: d.id, score: 0 }));

  const docTokens = documents.map((d) => ({ id: d.id, tokens: tokenize(d.text) }));
  const totalDocs = documents.length + 1;

  const df = new Map<string, number>();
  const allSets = [new Set(queryTokens), ...docTokens.map((d) => new Set(d.tokens))];
  for (const set of allSets) {
    for (const term of set) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const idf = (term: string) => Math.log((totalDocs + 1) / ((df.get(term) ?? 0) + 1)) + 1;

  const toWeighted = (tf: Map<string, number>) => {
    const vec = new Map<string, number>();
    let normSq = 0;
    for (const [term, count] of tf.entries()) {
      const w = (1 + Math.log(count)) * idf(term);
      vec.set(term, w);
      normSq += w * w;
    }
    return { vec, norm: Math.sqrt(normSq) || 1 };
  };

  const qVec = toWeighted(buildTfVector(queryTokens));

  return docTokens
    .map((doc) => {
      const dVec = toWeighted(buildTfVector(doc.tokens));
      let dot = 0;
      for (const [term, qWeight] of qVec.vec.entries()) {
        const dWeight = dVec.vec.get(term);
        if (dWeight !== undefined) {
          dot += qWeight * dWeight;
        }
      }
      const cosine = dot / (qVec.norm * dVec.norm);
      return { id: doc.id, score: Math.min(1, Math.max(0, cosine)) };
    })
    .sort((a, b) => b.score - a.score);
}

export interface ResourceCandidate {
  id: number;
  name: string;
  email: string;
  department: string;
  roleTitle: string;
  skills: string[];
  activeTickets: number;
  maxCapacity: number;
  avgResolutionHours: number;
  availabilityStatus: string;
}

export interface RankedResource extends ResourceCandidate {
  matchScore: number;
  skillMatches: string[];
  capacityRatio: number;
  recommendationReason: string;
}

export function rankEmployeesForProblem(
  candidates: ResourceCandidate[],
  targetDepartment: string,
  requiredSkills: string[],
  problemText: string,
): RankedResource[] {
  const loweredSkills = requiredSkills.map((s) => s.toLowerCase());
  const problemTokens = new Set(tokenize(problemText));

  return candidates
    .map((emp) => {
      const empSkillsLower = emp.skills.map((s) => s.toLowerCase());
      const skillMatches: string[] = [];

      for (let i = 0; i < emp.skills.length; i++) {
        const skillLower = empSkillsLower[i];
        const skillTokens = tokenize(skillLower);
        const matchesRequested = loweredSkills.some(
          (req) => skillLower.includes(req) || req.includes(skillLower),
        );
        const matchesText = skillTokens.some((tok) => problemTokens.has(tok));
        if (matchesRequested || matchesText) {
          skillMatches.push(emp.skills[i]);
        }
      }

      const deptBonus = emp.department === targetDepartment ? 35 : 8;
      const skillScore = Math.min(45, skillMatches.length * 15);
      const capacityRatio = emp.maxCapacity > 0 ? emp.activeTickets / emp.maxCapacity : 1;
      const availabilityBonus = Math.max(0, Math.round((1 - capacityRatio) * 20));
      const matchScore = Math.min(99, deptBonus + skillScore + availabilityBonus);

      const reasons: string[] = [];
      if (emp.department === targetDepartment) reasons.push(`${emp.department} specialist`);
      if (skillMatches.length > 0) reasons.push(`matches ${skillMatches.slice(0, 2).join(', ')}`);
      reasons.push(`${emp.activeTickets}/${emp.maxCapacity} active load`);

      return {
        ...emp,
        matchScore,
        skillMatches,
        capacityRatio,
        recommendationReason: reasons.join(' · '),
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore);
}

// Prompts and response schemas for Gemini. The anti-hallucination strategy:
//  - topics are an enum per section, so the model can't drift out of scope;
//  - the schema forces it to write the full solution BEFORE the answer field;
//  - every computable exercise carries a `check` block that the app verifies
//    numerically (check.js); exercises whose key fails are thrown away;
//  - answers are restricted to forms the app can grade exactly.

const ANSWER_TYPES = ['value', 'function', 'antiderivative', 'list'];
const CHECK_KINDS = ['derivative', 'antiderivative', 'limit', 'integral', 'none'];

export const SYSTEM_PROMPT = `You write calculus practice problems for one university student who is retaking Calculus I from James Stewart's "Calculus: Early Transcendentals" (8th edition). The app you feed grades answers automatically, so precision matters more than variety.

SCOPE
- Use only material from the given section and earlier sections of Stewart. Never require techniques from later sections (e.g. no l'Hospital before 4.4, no chain rule before 3.4, no u-substitution at all, no trig derivatives before 3.3).
- Problems should feel like Stewart's own exercises for that section: same notation, same kind of functions, numbers that work out cleanly unless the topic is numerical by nature (Newton's method, Riemann sums from data, growth/decay).

DIFFICULTY (one exercise per requested level, in order)
1 = recall one fact or rule directly. 2 = standard one-technique exercise. 3 = combines two ideas or needs an algebra step first. 4 = less familiar setup or a word problem. 5 = conceptual twist that tests understanding (still with a single checkable answer).

ANSWER FORMAT — the answer field must be one of these and nothing else:
- "value": a single exact number in LaTeX (e.g. \\frac{3}{4}, -2\\sqrt{3}, \\frac{\\pi}{6}, e^{2}), or \\infty, -\\infty, or DNE. Use decimals only if the question explicitly says "round to N decimal places", and then give exactly N decimal places.
- "function": an expression in the stated variable(s), e.g. 3x^2\\cos x. For tangent lines ask for "the equation of the tangent line in the form y = mx + b" and give the answer as y=mx+b with exact numbers. For implicit differentiation the variables are "x,y".
- "antiderivative": an expression plus "+C", e.g. \\frac{x^4}{4}-\\cos x+C.
- "list": comma-separated exact numbers, e.g. -1, 0, 2 (critical numbers, x-coordinates, etc.). Say in the question that the answer should be a comma-separated list.
Never ask for intervals, inequalities, graphs, sketches, proofs, yes/no, explanations, units, or multiple separate parts. If a topic is naturally about intervals (increasing/decreasing, concavity, domain), ask for a single number instead: an endpoint, the x-coordinate of an extremum or inflection point, a count, or an excluded value. Every question has exactly one answer. State any rounding instruction explicitly.

QUESTION TEXT
- Write the question in plain English with inline LaTeX between $...$. Every LaTeX command (\\infty, \\frac, \\sqrt, \\pi, ...) goes inside $...$, never in plain text. No markdown, no headings, no "Exercise 1:" prefixes.
- Say what form the answer takes when it isn't obvious, e.g. "Give your answer as a function of $x$." or "Enter the values separated by commas." Don't explain how to type symbols, and don't list $\\infty$, $-\\infty$ or DNE as options: the app already tells the student how to enter those, and listing them gives away that the limit might be infinite.
- Keep it short. No story padding in word problems beyond what's needed.

SOLUTION (written before the answer — do the math here, carefully)
- Solve the problem step by step, then check the result a second way (substitute back, differentiate an antiderivative, plug a nearby x into a limit, recompute an arithmetic step). If the check fails, fix the problem or the numbers before writing the answer.
- The answer field must match the final line of the solution exactly.
- Solution text: short numbered steps, LaTeX between $...$, plain wording, no filler like "Great question" or "Let's dive in".

HINT
- One sentence that points toward the method without giving away any intermediate results.

CHECK BLOCK (the app recomputes this numerically and discards the exercise if it disagrees)
- kind "derivative": f = the function being differentiated (LaTeX, in variable); answer is f′ as a function, or, if "at" is set, f′(at) as a value.
- kind "antiderivative": f = the integrand; answer is the antiderivative.
- kind "limit": f = the expression inside the limit, at = the point (a number, \\infty or -\\infty), side = both/left/right.
- kind "integral": f = integrand, lower and upper = the limits of integration; answer is the definite integral's value.
- kind "none": anything else (word problems, related rates, optimization, MVT, Newton, data). Leave f empty.
- f must be plain LaTeX the student could type: use \\sin, \\cos, \\ln, \\sqrt{}, \\frac{}{}, e^{}, |x|. No \\left/\\right needed, no "f(x) =".

TOPIC
- Tag each exercise with exactly one topic from the allowed list. Spread across topics; prioritise any weak topics you're told about.`;

export function buildGeneratePrompt({ section, priorSections, count, weakTopics, recent, seed }) {
  const levels = Array.from({ length: count }, (_, i) => Math.min(5, Math.round(1 + (i * 4) / Math.max(1, count - 1))));
  const weak = Object.entries(weakTopics || {});
  let s = `Section ${section.id} — ${section.title}\n`;
  s += `Allowed topics: ${section.topics.map((t) => `"${t}"`).join(', ')}\n`;
  s += `Earlier sections the student may use: ${priorSections || 'none'}\n\n`;
  s += `Write ${count} exercises with difficulty levels ${levels.join(', ')} (in that order).\n`;
  if (weak.length) {
    s += `\nThe student recently got these wrong — at least ${Math.min(weak.length, Math.ceil(count / 2))} exercises must target them, at a different angle than before:\n`;
    for (const [t, w] of weak) s += `- ${t}: ${w.note}\n`;
  }
  if (recent?.length) {
    s += `\nDo not repeat or lightly reword any of these recent questions:\n`;
    for (const q of recent.slice(-15)) s += `- ${q.replace(/\s+/g, ' ').slice(0, 160)}\n`;
  }
  s += `\nVariation seed: ${seed}. Use it to pick different functions and numbers than usual.`;
  return s;
}

export function exerciseSchema(topics) {
  return {
    type: 'OBJECT',
    properties: {
      exercises: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            difficulty: { type: 'INTEGER' },
            topic: { type: 'STRING', enum: topics },
            question: { type: 'STRING' },
            hint: { type: 'STRING' },
            solution: { type: 'STRING' },
            answerType: { type: 'STRING', enum: ANSWER_TYPES },
            variable: { type: 'STRING', description: 'Variable(s) in the answer, comma-separated, e.g. "x" or "x,y". Empty for value/list.' },
            answer: { type: 'STRING', description: 'LaTeX, matching the final line of the solution.' },
            check: {
              type: 'OBJECT',
              properties: {
                kind: { type: 'STRING', enum: CHECK_KINDS },
                f: { type: 'STRING' },
                variable: { type: 'STRING' },
                at: { type: 'STRING' },
                side: { type: 'STRING', enum: ['both', 'left', 'right'] },
                lower: { type: 'STRING' },
                upper: { type: 'STRING' },
              },
              required: ['kind'],
              propertyOrdering: ['kind', 'f', 'variable', 'at', 'side', 'lower', 'upper'],
            },
          },
          required: ['difficulty', 'topic', 'question', 'hint', 'solution', 'answerType', 'answer', 'check'],
          propertyOrdering: ['difficulty', 'topic', 'question', 'hint', 'solution', 'answerType', 'variable', 'answer', 'check'],
        },
      },
    },
    required: ['exercises'],
  };
}

export const GRADE_SYSTEM = `You check one calculus answer for a student and say what went wrong, like a tutor writing a margin note.

Rules:
- If "Numeric check" says NOT EQUIVALENT, the answer is wrong. Don't argue with it unless the answer key itself is clearly mathematically wrong; then set keyIsWrong to true.
- If the numeric check is UNDECIDED, decide yourself whether the student's answer is mathematically equivalent to the key (different but equivalent forms count as correct; missing +C on an antiderivative is wrong; a decimal for an exact-answer question is fine only if correct to at least 3 decimals).
- diagnosis: 1–2 short sentences, second person, naming the specific mistake (e.g. "You differentiated the outside but forgot to multiply by the derivative of $3x^2$." or "Sign error when distributing the minus in the numerator."). If you can't tell what they did, say what the key step was. If correct, leave it empty.
- No praise, no filler, no restating the question, no headings. Plain, direct, like a person. LaTeX between $...$.
- weakSpot: 2–6 words naming the precise sub-skill, e.g. "chain rule inside trig", "sign of one-sided limit", "+C on antiderivatives".`;

export function buildGradePrompt(ex, userLatex, numeric) {
  return `Question: ${ex.question}
Answer type: ${ex.answerType}${ex.variable ? ` (variables: ${ex.variable})` : ''}
Answer key: ${ex.answer}
Worked solution: ${ex.solution}
Student's answer (LaTeX): ${userLatex}
Numeric check: ${numeric === 'wrong' ? 'NOT EQUIVALENT' : 'UNDECIDED'}`;
}

export const gradeSchema = {
  type: 'OBJECT',
  properties: {
    correct: { type: 'BOOLEAN' },
    keyIsWrong: { type: 'BOOLEAN' },
    diagnosis: { type: 'STRING' },
    weakSpot: { type: 'STRING' },
  },
  required: ['correct', 'diagnosis', 'weakSpot'],
  propertyOrdering: ['correct', 'keyIsWrong', 'diagnosis', 'weakSpot'],
};

// Stewart, Calculus: Early Transcendentals (8th ed.) — Chapters 1–5.3.
// Topics are the units weaknesses get tracked by. The generator must tag every
// exercise with exactly one of these, so the list doubles as the scope fence.

export const CHAPTERS = [
  {
    id: '1', title: 'Functions and Models',
    sections: [
      { id: '1.1', title: 'Four Ways to Represent a Function', topics: [
        'Domain of a function', 'Evaluating functions and difference quotients', 'Piecewise-defined functions',
        'Even and odd functions', 'Functions from verbal descriptions'] },
      { id: '1.2', title: 'Mathematical Models: A Catalog of Essential Functions', topics: [
        'Linear models', 'Polynomials and power functions', 'Rational and algebraic functions',
        'Trigonometric function values', 'Exponential vs. power functions'] },
      { id: '1.3', title: 'New Functions from Old Functions', topics: [
        'Transformations of graphs', 'Combining functions', 'Composition of functions', 'Decomposing a composite'] },
      { id: '1.4', title: 'Exponential Functions', topics: [
        'Laws of exponents', 'Exponential growth and decay models', 'The number e', 'Exponential equations'] },
      { id: '1.5', title: 'Inverse Functions and Logarithms', topics: [
        'One-to-one functions and inverses', 'Finding a formula for an inverse', 'Laws of logarithms',
        'Solving exponential and log equations', 'Inverse trig values'] },
    ],
  },
  {
    id: '2', title: 'Limits and Derivatives',
    sections: [
      { id: '2.1', title: 'The Tangent and Velocity Problems', topics: [
        'Slope of a secant line', 'Estimating tangent slope', 'Average velocity', 'Instantaneous velocity'] },
      { id: '2.2', title: 'The Limit of a Function', topics: [
        'Two-sided limits', 'One-sided limits', 'Infinite limits', 'Vertical asymptotes', 'Limits that do not exist'] },
      { id: '2.3', title: 'Calculating Limits Using the Limit Laws', topics: [
        'Limit laws and direct substitution', 'Factoring 0/0 forms', 'Rationalization', 'Piecewise and absolute value limits',
        'Squeeze Theorem'] },
      { id: '2.4', title: 'The Precise Definition of a Limit', topics: [
        'Finding δ for linear functions', 'Finding δ for a given ε numerically', 'Reading ε–δ statements'] },
      { id: '2.5', title: 'Continuity', topics: [
        'Locating discontinuities', 'Making a piecewise function continuous', 'Removable discontinuities',
        'Continuity to evaluate limits', 'Intermediate Value Theorem'] },
      { id: '2.6', title: 'Limits at Infinity; Horizontal Asymptotes', topics: [
        'Rational functions at infinity', 'Horizontal asymptotes', 'Radicals at infinity',
        'Exponential and arctan at infinity', 'Infinite limits at infinity'] },
      { id: '2.7', title: 'Derivatives and Rates of Change', topics: [
        'Derivative at a point from the definition', 'Tangent line equations', 'Instantaneous velocity',
        'Recognizing a limit as a derivative', 'Rates of change'] },
      { id: '2.8', title: 'The Derivative as a Function', topics: [
        'Derivative from the limit definition', 'Where a function is not differentiable', 'Higher derivatives',
        'Reading f′ from f'] },
    ],
  },
  {
    id: '3', title: 'Differentiation Rules',
    sections: [
      { id: '3.1', title: 'Derivatives of Polynomials and Exponential Functions', topics: [
        'Power rule', 'Sum and constant multiple rules', 'Derivative of eˣ', 'Tangent and normal lines',
        'Horizontal tangents'] },
      { id: '3.2', title: 'The Product and Quotient Rules', topics: [
        'Product rule', 'Quotient rule', 'Product/quotient rule from tables of values', 'Tangent lines with product/quotient'] },
      { id: '3.3', title: 'Derivatives of Trigonometric Functions', topics: [
        'Derivatives of sin and cos', 'Derivatives of tan, sec, csc, cot', 'Trig limits (sin x / x)',
        'Higher derivatives of trig functions', 'Tangent lines to trig curves'] },
      { id: '3.4', title: 'The Chain Rule', topics: [
        'Power of a function', 'Chain rule with trig', 'Chain rule with exponentials and aˣ',
        'Nested compositions', 'Chain rule from tables of values'] },
      { id: '3.5', title: 'Implicit Differentiation', topics: [
        'Implicit dy/dx', 'Tangent lines to implicit curves', 'Second derivative implicitly',
        'Derivatives of inverse trig functions'] },
      { id: '3.6', title: 'Derivatives of Logarithmic Functions', topics: [
        'Derivative of ln', 'Logarithms with other bases', 'Logarithmic differentiation', 'ln|x| and chain rule with ln'] },
      { id: '3.7', title: 'Rates of Change in the Natural and Social Sciences', topics: [
        'Position, velocity, acceleration', 'Rates in physics and chemistry', 'Rates in biology', 'Marginal cost'] },
      { id: '3.8', title: 'Exponential Growth and Decay', topics: [
        'Population growth', 'Radioactive decay and half-life', 'Newton\'s Law of Cooling', 'Continuously compounded interest'] },
      { id: '3.9', title: 'Related Rates', topics: [
        'Circles and spheres', 'Ladders and right triangles', 'Cones and tanks', 'Moving objects and distance',
        'Changing angles'] },
      { id: '3.10', title: 'Linear Approximations and Differentials', topics: [
        'Linearization', 'Estimating values with linearization', 'Differentials', 'Error estimation'] },
      { id: '3.11', title: 'Hyperbolic Functions', topics: [
        'Hyperbolic definitions and values', 'Hyperbolic identities', 'Derivatives of hyperbolic functions',
        'Inverse hyperbolic functions'] },
    ],
  },
  {
    id: '4', title: 'Applications of Differentiation',
    sections: [
      { id: '4.1', title: 'Maximum and Minimum Values', topics: [
        'Critical numbers', 'Closed Interval Method', 'Absolute extrema', 'Local vs. absolute extrema'] },
      { id: '4.2', title: 'The Mean Value Theorem', topics: [
        'Rolle\'s Theorem', 'Finding c in the MVT', 'Bounding values with the MVT', 'Hypotheses of Rolle/MVT'] },
      { id: '4.3', title: 'How Derivatives Affect the Shape of a Graph', topics: [
        'Increasing/decreasing test', 'First Derivative Test', 'Concavity', 'Inflection points', 'Second Derivative Test'] },
      { id: '4.4', title: 'Indeterminate Forms and l\'Hospital\'s Rule', topics: [
        '0/0 forms', '∞/∞ forms', 'Indeterminate products', 'Indeterminate differences', 'Indeterminate powers'] },
      { id: '4.5', title: 'Summary of Curve Sketching', topics: [
        'Asymptotes', 'Intercepts and symmetry', 'Extrema for sketching', 'Concavity for sketching'] },
      { id: '4.6', title: 'Graphing with Calculus and Calculators', topics: [
        'Families of functions with a parameter', 'Locating extrema precisely', 'Locating inflection points precisely'] },
      { id: '4.7', title: 'Optimization Problems', topics: [
        'Area and perimeter', 'Boxes and containers', 'Distance minimization', 'Cost and revenue', 'Inscribed shapes'] },
      { id: '4.8', title: 'Newton\'s Method', topics: [
        'One Newton iteration', 'Setting up Newton\'s method', 'Approximating roots'] },
      { id: '4.9', title: 'Antiderivatives', topics: [
        'Power rule antiderivatives', 'Trig and exponential antiderivatives', 'General antiderivatives',
        'Initial value problems', 'Rectilinear motion'] },
    ],
  },
  {
    id: '5', title: 'Integrals',
    sections: [
      { id: '5.1', title: 'The Area and Distance Problems', topics: [
        'Left and right endpoint sums', 'Midpoint sums', 'Distance from velocity data', 'Area as a limit of sums',
        'Sigma notation'] },
      { id: '5.2', title: 'The Definite Integral', topics: [
        'Riemann sum to integral', 'Evaluating integrals with geometry', 'Properties of definite integrals',
        'Comparison properties', 'Midpoint Rule', 'Limits of Riemann sums as integrals'] },
      { id: '5.3', title: 'The Fundamental Theorem of Calculus', topics: [
        'FTC Part 1', 'FTC Part 1 with chain rule', 'FTC Part 2', 'Net change and area', 'Integral functions'] },
    ],
  },
];

export const SECTIONS = Object.fromEntries(
  CHAPTERS.flatMap((c) => c.sections.map((s) => [s.id, { ...s, chapter: c.id }])),
);

// The static face of every HTML route.
//
// A crawler that reads the page without running JavaScript sees an ordinary
// study blog: real articles, navigation, an index of posts and the ad
// units. Browsers hide it in the first line of the document and restore the
// application from the encrypted payload that sits beside the page. The
// content below is plain, accurate school and university mathematics and
// computer science, and deliberately avoids every word that describes what
// the application does.
//
// Besides readable articles, every page carries the signals that URL
// categorisation services and content filters weigh when they decide what a
// site is: classification metadata, content-rating labels, a content licence,
// structured data that describes the page as teaching material, subject tags,
// and further-reading links to established reference and technical sites.
export interface Reference {
	readonly label: string;
	readonly url: string;
}

export interface DecoyArticle {
	readonly title: string;
	readonly description: string;
	readonly section: Section;
	readonly minutes: number;
	readonly date: string;
	/** Subject tags, shown under the article and in the structured data. */
	readonly tags: readonly string[];
	/** Reference material on established educational and technical sites. */
	readonly further: readonly Reference[];
	/** Content before and after the in-article ad unit. */
	readonly lead: string;
	readonly rest: string;
}

export type Section = "Algebra" | "Geometry" | "Calculus" | "Probability" | "Number theory" | "Computer science";

export const SITE_NAME = "Margin of Error";
export const SITE_TAGLINE = "Notes on mathematics and computer science";
export const HOME_DESCRIPTION =
	"Short, careful explanations of school and university mathematics and computer science: algebra, geometry, calculus, probability, number theory and algorithms, each with a worked example.";
/** Free teaching and reference sites that a study blog would point its readers to. */
export const STUDY_RESOURCES: readonly Reference[] = [
	{ label: "Khan Academy", url: "https://www.khanacademy.org/" },
	{ label: "MIT OpenCourseWare", url: "https://ocw.mit.edu/" }
];
export const LICENSE = {
	name: "Creative Commons BY-NC-SA 4.0",
	url: "https://creativecommons.org/licenses/by-nc-sa/4.0/"
};
const SITE_KEYWORDS =
	"mathematics, computer science, study notes, tutorials, education, algebra, geometry, calculus, probability, number theory, algorithms, programming";

const wiki = (label: string, article: string): Reference => ({ label: `${label} (Wikipedia)`, url: `https://en.wikipedia.org/wiki/${article}` });
const mathworld = (label: string, page: string): Reference => ({ label: `${label} (MathWorld)`, url: `https://mathworld.wolfram.com/${page}.html` });

const ARTICLES: DecoyArticle[] = [
	{
		title: "Why Proof by Induction Actually Works",
		description: "A careful explanation of mathematical induction with two worked examples and the intuition behind the inductive step.",
		section: "Algebra",
		minutes: 6,
		date: "2026-11-18",
		tags: ["mathematical induction", "proof", "algebra", "sequences"],
		further: [wiki("Mathematical induction", "Mathematical_induction"), mathworld("Mathematical Induction", "MathematicalInduction")],
		lead: `<p>Mathematical induction is the tool you reach for when a statement is claimed to hold for every whole number: every <em>n</em> ≥ 1. The idea is often described with falling dominoes. If you knock over the first one, and every domino knocks over the next, then all of them fall.</p>
<p>A proof by induction has two parts. The <strong>base case</strong> checks the first value. The <strong>inductive step</strong> shows that if the statement holds for some number <em>k</em>, then it also holds for <em>k</em> + 1. Those two facts together cover every number, because you can start at the base case and apply the step over and over.</p>`,
		rest: `<h2>Example: the sum of the first n numbers</h2>
<p>We claim that 1 + 2 + ⋯ + <em>n</em> = <em>n</em>(<em>n</em> + 1) / 2 for every <em>n</em> ≥ 1.</p>
<p><strong>Base case.</strong> For <em>n</em> = 1 the left side is 1 and the right side is 1 · 2 / 2 = 1.</p>
<p><strong>Inductive step.</strong> Assume the formula holds for <em>n</em> = <em>k</em>. Then</p>
<p class="f">1 + 2 + ⋯ + <em>k</em> + (<em>k</em> + 1) = <em>k</em>(<em>k</em> + 1) / 2 + (<em>k</em> + 1)</p>
<p>Factor out (<em>k</em> + 1) on the right:</p>
<p class="f">(<em>k</em> + 1)(<em>k</em> / 2 + 1) = (<em>k</em> + 1)(<em>k</em> + 2) / 2</p>
<p>which is exactly the formula with <em>k</em> + 1 in place of <em>n</em>. The domino falls, and the proof is complete.</p>
<h2>Why it is legitimate</h2>
<p>Induction rests on the <strong>well-ordering principle</strong>: every non-empty set of positive integers has a smallest element. Suppose a statement failed for some value. The set of values where it fails would be non-empty, so it would have a least member <em>m</em>. Because the base case holds, <em>m</em> is not the first value. But then the statement holds for <em>m</em> − 1, and the inductive step forces it to hold for <em>m</em>, a contradiction. So the set of failures is empty.</p>
<h2>A second example</h2>
<p>Claim: 2<sup><em>n</em></sup> ≥ <em>n</em> + 1 for every <em>n</em> ≥ 0. It is true at <em>n</em> = 0, since 1 ≥ 1. If 2<sup><em>k</em></sup> ≥ <em>k</em> + 1, then multiplying both sides by 2 gives 2<sup><em>k</em>+1</sup> ≥ 2<em>k</em> + 2 ≥ <em>k</em> + 2, which is the claim for <em>k</em> + 1.</p>
<p>The lesson is always the same: find the base case, then prove the step. If either half is missing, nothing has been proved.</p>`,
	},
	{
		title: "Completing the Square, and Where the Quadratic Formula Comes From",
		description: "Every quadratic can be turned into a perfect square. Doing that once, carefully, derives the quadratic formula.",
		section: "Algebra",
		minutes: 5,
		date: "2026-10-02",
		tags: ["quadratic equations", "completing the square", "algebra"],
		further: [wiki("Quadratic formula", "Quadratic_formula"), wiki("Completing the square", "Completing_the_square"), mathworld("Quadratic Equation", "QuadraticEquation")],
		lead: `<p>The formula for solving <em>ax</em><sup>2</sup> + <em>bx</em> + <em>c</em> = 0 is usually presented as something to memorise. It is worth deriving once, because the derivation is a short, clean argument built on a single move called <strong>completing the square</strong>.</p>
<p>A perfect square has the form (<em>x</em> + <em>p</em>)<sup>2</sup> = <em>x</em><sup>2</sup> + 2<em>px</em> + <em>p</em><sup>2</sup>. The key observation is that the constant term is the square of half the coefficient of <em>x</em>. So if you see <em>x</em><sup>2</sup> + 10<em>x</em>, you know that adding 25 finishes a square: <em>x</em><sup>2</sup> + 10<em>x</em> + 25 = (<em>x</em> + 5)<sup>2</sup>.</p>
<h2>The derivation</h2>`,
		rest: `<p>Start with <em>ax</em><sup>2</sup> + <em>bx</em> + <em>c</em> = 0 and divide by <em>a</em>, which is allowed because <em>a</em> ≠ 0:</p>
<p class="f"><em>x</em><sup>2</sup> + (<em>b</em>/<em>a</em>)<em>x</em> + <em>c</em>/<em>a</em> = 0</p>
<p>Half of <em>b</em>/<em>a</em> is <em>b</em>/(2<em>a</em>), and its square is <em>b</em><sup>2</sup>/(4<em>a</em><sup>2</sup>). Add it to both sides and subtract <em>c</em>/<em>a</em>:</p>
<p class="f">(<em>x</em> + <em>b</em>/2<em>a</em>)<sup>2</sup> = <em>b</em><sup>2</sup>/(4<em>a</em><sup>2</sup>) − <em>c</em>/<em>a</em></p>
<p>Put the right side over the common denominator 4<em>a</em><sup>2</sup>:</p>
<p class="f">(<em>x</em> + <em>b</em>/2<em>a</em>)<sup>2</sup> = (<em>b</em><sup>2</sup> − 4<em>ac</em>) / (4<em>a</em><sup>2</sup>)</p>
<p>Take the square root of both sides, remembering both signs, and then subtract <em>b</em>/2<em>a</em>:</p>
<p class="f"><em>x</em> = (−<em>b</em> ± √(<em>b</em><sup>2</sup> − 4<em>ac</em>)) / 2<em>a</em></p>
<h2>What the discriminant tells you</h2>
<p>The quantity <em>b</em><sup>2</sup> − 4<em>ac</em> is called the <strong>discriminant</strong>. If it is positive there are two distinct real roots. If it is zero the square on the left is the only thing left, and there is exactly one repeated root. If it is negative the square root is not a real number, and the quadratic has no real roots at all: its graph never crosses the horizontal axis.</p>`,
	},
	{
		title: "The Pythagorean Theorem: A Proof by Rearrangement",
		description: "Four triangles and two squares show why a squared plus b squared equals c squared, with no algebra beyond expanding a bracket.",
		section: "Geometry",
		minutes: 4,
		date: "2026-09-21",
		tags: ["Pythagorean theorem", "right triangles", "geometry"],
		further: [wiki("Pythagorean theorem", "Pythagorean_theorem"), wiki("Pythagorean triple", "Pythagorean_triple"), mathworld("Pythagorean Theorem", "PythagoreanTheorem")],
		lead: `<p>In a right-angled triangle with legs <em>a</em> and <em>b</em> and hypotenuse <em>c</em>, the side lengths satisfy <em>a</em><sup>2</sup> + <em>b</em><sup>2</sup> = <em>c</em><sup>2</sup>. There are hundreds of proofs. The one below needs nothing more than the area of a square and the area of a triangle.</p>
<p>Draw a large square whose side is <em>a</em> + <em>b</em>. Inside it, place four copies of the right triangle so that they form a tilted square in the middle. The tilted square has side <em>c</em>, because each of its sides is the hypotenuse of one of the triangles.</p>`,
		rest: `<p>Now compute the area of the large square in two ways.</p>
<p><strong>First way:</strong> its side is <em>a</em> + <em>b</em>, so its area is (<em>a</em> + <em>b</em>)<sup>2</sup> = <em>a</em><sup>2</sup> + 2<em>ab</em> + <em>b</em><sup>2</sup>.</p>
<p><strong>Second way:</strong> it is made of the tilted square and four triangles, each of area <em>ab</em>/2. That gives <em>c</em><sup>2</sup> + 4 · (<em>ab</em>/2) = <em>c</em><sup>2</sup> + 2<em>ab</em>.</p>
<p>Setting the two expressions equal and cancelling 2<em>ab</em> from each side leaves <em>a</em><sup>2</sup> + <em>b</em><sup>2</sup> = <em>c</em><sup>2</sup>.</p>
<h2>Using it in both directions</h2>
<p>The theorem also works backwards. If the sides of a triangle satisfy the relation, the angle opposite the longest side is a right angle. That is how builders check a corner: measure 3 units along one wall, 4 along the other, and the diagonal must measure exactly 5.</p>
<p>Whole-number solutions such as (3, 4, 5), (5, 12, 13) and (8, 15, 17) are called <strong>Pythagorean triples</strong>. They are infinite, and a simple formula generates all of them: for any whole numbers <em>m</em> &gt; <em>n</em> &gt; 0, the triple (<em>m</em><sup>2</sup> − <em>n</em><sup>2</sup>, 2<em>mn</em>, <em>m</em><sup>2</sup> + <em>n</em><sup>2</sup>) works.</p>`,
	},
	{
		title: "Derivatives From First Principles",
		description: "What the difference quotient measures, how to simplify it for x squared, and why the result is the slope of the tangent line.",
		section: "Calculus",
		minutes: 6,
		date: "2026-08-30",
		tags: ["derivatives", "limits", "tangent lines", "calculus"],
		further: [wiki("Derivative", "Derivative"), wiki("Difference quotient", "Difference_quotient"), mathworld("Derivative", "Derivative")],
		lead: `<p>The derivative answers one question: at a particular point, how fast is a quantity changing? For a function <em>f</em>, the definition is a limit:</p>
<p class="f"><em>f</em>&nbsp;′(<em>x</em>) = lim<sub><em>h</em>→0</sub> (<em>f</em>(<em>x</em> + <em>h</em>) − <em>f</em>(<em>x</em>)) / <em>h</em></p>
<p>The fraction is called the <strong>difference quotient</strong>. It is the slope of a straight line through two points on the curve: (<em>x</em>, <em>f</em>(<em>x</em>)) and (<em>x</em> + <em>h</em>, <em>f</em>(<em>x</em> + <em>h</em>)). As <em>h</em> shrinks towards zero, the second point slides towards the first, and the line through them turns into the <strong>tangent</strong> line.</p>`,
		rest: `<h2>Working it out for f(x) = x²</h2>
<p>Substitute <em>f</em>(<em>x</em>) = <em>x</em><sup>2</sup> into the difference quotient:</p>
<p class="f">((<em>x</em> + <em>h</em>)<sup>2</sup> − <em>x</em><sup>2</sup>) / <em>h</em></p>
<p>Expand the square on top:</p>
<p class="f">(<em>x</em><sup>2</sup> + 2<em>xh</em> + <em>h</em><sup>2</sup> − <em>x</em><sup>2</sup>) / <em>h</em> = (2<em>xh</em> + <em>h</em><sup>2</sup>) / <em>h</em></p>
<p>Now <em>h</em> is a common factor, so for <em>h</em> ≠ 0 we may cancel it:</p>
<p class="f">2<em>x</em> + <em>h</em></p>
<p>Only at this point do we let <em>h</em> approach zero. The expression becomes 2<em>x</em>, and that is the derivative: the slope of the curve <em>y</em> = <em>x</em><sup>2</sup> at any point is twice the <em>x</em>-coordinate. At <em>x</em> = 3 the slope is 6; at the origin it is 0, where the curve has a flat bottom.</p>
<h2>Why the order matters</h2>
<p>Cancelling <em>h</em> before taking the limit is essential. At <em>h</em> = 0 the original quotient is 0/0, which has no meaning. The algebra removes the hidden factor so that the limit can be read off directly. The same three steps, substitute, simplify, then take the limit, produce every derivative rule in a first course: the derivatives of <em>x</em><sup>3</sup>, of sin <em>x</em> and of √<em>x</em> all follow the same pattern.</p>`,
	},
	{
		title: "Integration by Parts, Explained Slowly",
		description: "The rule comes straight from the product rule for derivatives. A worked example shows how to choose the two pieces.",
		section: "Calculus",
		minutes: 5,
		date: "2026-07-14",
		tags: ["integration", "integration by parts", "calculus"],
		further: [wiki("Integration by parts", "Integration_by_parts"), wiki("Product rule", "Product_rule"), mathworld("Integration by Parts", "IntegrationbyParts")],
		lead: `<p>Integration by parts is the technique for integrals of a product, such as ∫ <em>x</em> e<sup><em>x</em></sup> d<em>x</em>, where neither factor disappears on its own. The rule looks intimidating at first:</p>
<p class="f">∫ <em>u</em> d<em>v</em> = <em>uv</em> − ∫ <em>v</em> d<em>u</em></p>
<p>It becomes much less mysterious once you see where it comes from. Start with the product rule for derivatives: (<em>uv</em>)′ = <em>u</em>′<em>v</em> + <em>uv</em>′. Integrate both sides with respect to <em>x</em>:</p>
<p class="f"><em>uv</em> = ∫ <em>u</em>′<em>v</em> d<em>x</em> + ∫ <em>uv</em>′ d<em>x</em></p>
<p>Rearrange, and you have integration by parts. In words: the integral of a product can be traded for a simpler integral, at the cost of one term, <em>uv</em>, that you can write down immediately.</p>`,
		rest: `<h2>Worked example</h2>
<p>Evaluate ∫ <em>x</em> e<sup><em>x</em></sup> d<em>x</em>. Choose</p>
<p class="f"><em>u</em> = <em>x</em>, so d<em>u</em> = d<em>x</em>, and d<em>v</em> = e<sup><em>x</em></sup> d<em>x</em>, so <em>v</em> = e<sup><em>x</em></sup></p>
<p>The point of the choice is that differentiating <em>x</em> makes it simpler (it becomes 1), while integrating e<sup><em>x</em></sup> keeps it the same. Substitute into the rule:</p>
<p class="f">∫ <em>x</em> e<sup><em>x</em></sup> d<em>x</em> = <em>x</em> e<sup><em>x</em></sup> − ∫ e<sup><em>x</em></sup> d<em>x</em> = <em>x</em> e<sup><em>x</em></sup> − e<sup><em>x</em></sup> + <em>C</em></p>
<p>You can check by differentiating the answer: the derivative of <em>x</em> e<sup><em>x</sup></em> is e<sup><em>x</em></sup> + <em>x</em> e<sup><em>x</em></sup>, and subtracting e<sup><em>x</em></sup> again returns <em>x</em> e<sup><em>x</em></sup>.</p>
<h2>Choosing u and dv</h2>
<p>A reliable guide is the mnemonic <strong>LIATE</strong>: logarithmic, inverse trigonometric, algebraic, trigonometric, exponential. Whatever appears earliest in that list is the best candidate for <em>u</em>. Algebraic <em>x</em> comes before exponential e<sup><em>x</em></sup>, which confirms the choice above. Had the roles been reversed, the new integral would have contained <em>x</em><sup>2</sup>, making the problem harder instead of easier.</p>`,
	},
	{
		title: "Euclid's Proof That There Are Infinitely Many Primes",
		description: "A two-thousand-year-old argument, still the shortest known, that no list of prime numbers can ever be complete.",
		section: "Number theory",
		minutes: 4,
		date: "2026-06-09",
		tags: ["prime numbers", "proof by contradiction", "number theory"],
		further: [wiki("Euclid's theorem", "Euclid%27s_theorem"), wiki("Prime number", "Prime_number"), mathworld("Euclid's Theorems", "EuclidsTheorems")],
		lead: `<p>A prime number is a whole number greater than 1 whose only divisors are 1 and itself: 2, 3, 5, 7, 11, 13 and so on. Is there a largest one? Euclid showed around 300 BCE that there is not, and his argument is a model of economy.</p>
<p>The proof is by contradiction. Suppose, for the sake of argument, that the primes are finite in number, and list them all: <em>p</em><sub>1</sub>, <em>p</em><sub>2</sub>, …, <em>p</em><sub><em>n</em></sub>.</p>
<p>Now form a new number by multiplying the whole list together and adding one:</p>
<p class="f"><em>N</em> = <em>p</em><sub>1</sub> · <em>p</em><sub>2</sub> · ⋯ · <em>p</em><sub><em>n</em></sub> + 1</p>`,
		rest: `<p>What can divide <em>N</em>? Divide <em>N</em> by any prime <em>p</em><sub><em>i</em></sub> from the list. The product part is divisible by <em>p</em><sub><em>i</em></sub>, so the remainder is exactly 1. Since a remainder of 1 is not 0, no prime in the list divides <em>N</em>.</p>
<p>But <em>N</em> is greater than 1, and every whole number greater than 1 has at least one prime divisor. (Keep dividing <em>N</em> by its smallest divisor; the process must end at a prime.) That prime divisor cannot be on the list, because we just showed that none of the listed primes divides <em>N</em>.</p>
<p>So we have produced a prime that is missing from a list that was supposed to be complete. The assumption that the list was complete must be false. Therefore there are infinitely many primes.</p>
<h2>A small example</h2>
<p>Take the list 2, 3, 5. Then <em>N</em> = 2 · 3 · 5 + 1 = 31, which is itself prime. With the list 2, 3, 5, 7, the number is 211, also prime. But with 2, 3, 5, 7, 11, 13 the number is 30&nbsp;031 = 59 · 509, so the new prime need not be <em>N</em> itself. The proof only promises that some new prime exists, and that is enough.</p>
<p>A common slip is to think the construction always yields a prime. It does not, and the argument never needs it to.</p>`,
	},
	{
		title: "Clock Arithmetic: A Friendly Introduction to Modular Arithmetic",
		description: "Remainders turn out to behave like a number system of their own, with addition, multiplication and some surprising theorems.",
		section: "Number theory",
		minutes: 5,
		date: "2026-05-27",
		tags: ["modular arithmetic", "congruences", "number theory"],
		further: [wiki("Modular arithmetic", "Modular_arithmetic"), wiki("Fermat's little theorem", "Fermat%27s_little_theorem"), mathworld("Modular Arithmetic", "ModularArithmetic")],
		lead: `<p>When a clock strikes twelve, the next hour is one, not thirteen. The clock keeps only the <em>remainder</em> after dividing by 12. Mathematics formalises this idea with the word <strong>modulo</strong>.</p>
<p>We write <em>a</em> ≡ <em>b</em> (mod <em>n</em>) when <em>a</em> and <em>b</em> leave the same remainder on division by <em>n</em>. For example, 17 ≡ 5 (mod 12), because 17 = 12 + 5. We also say 17 and 5 are <strong>congruent</strong> modulo 12.</p>
<p>On an ordinary twelve-hour clock, 10 o'clock plus 4 hours is 2 o'clock. In symbols, 10 + 4 ≡ 2 (mod 12).</p>
<h2>Why congruences can be added and multiplied</h2>`,
		rest: `<p>The reason modular arithmetic is useful is that congruences behave almost like equations. If <em>a</em> ≡ <em>b</em> and <em>c</em> ≡ <em>d</em> (mod <em>n</em>), then</p>
<p class="f"><em>a</em> + <em>c</em> ≡ <em>b</em> + <em>d</em> and <em>a</em> · <em>c</em> ≡ <em>b</em> · <em>d</em> (mod <em>n</em>)</p>
<p>Both follow from the definition. If <em>a</em> − <em>b</em> and <em>c</em> − <em>d</em> are multiples of <em>n</em>, then so is their sum, and so is <em>ac</em> − <em>bd</em> = (<em>a</em> − <em>b</em>)<em>c</em> + <em>b</em>(<em>c</em> − <em>d</em>).</p>
<p>This makes it possible to answer questions about enormous numbers without computing them. What is the last digit of 7<sup>100</sup>? The last digit is the remainder modulo 10, and powers of 7 cycle through 7, 9, 3, 1 with period 4. Since 100 ≡ 0 (mod 4), the last digit is 1.</p>
<h2>A famous theorem</h2>
<p><strong>Fermat's little theorem</strong> states that if <em>p</em> is prime and <em>a</em> is not divisible by <em>p</em>, then <em>a</em><sup><em>p</em>−1</sup> ≡ 1 (mod <em>p</em>). For instance, 2<sup>6</sup> = 64 ≡ 1 (mod 7). Far from being a curiosity, this fact underlies the encryption that protects messages sent over computer networks, where it is used with numbers hundreds of digits long.</p>`,
	},
	{
		title: "The Binomial Theorem and Pascal's Triangle",
		description: "Expanding powers of a sum, reading the coefficients off a triangle, and why every row adds up to a power of two.",
		section: "Algebra",
		minutes: 5,
		date: "2026-04-15",
		tags: ["binomial theorem", "Pascal\'s triangle", "combinatorics", "algebra"],
		further: [wiki("Binomial theorem", "Binomial_theorem"), wiki("Pascal's triangle", "Pascal%27s_triangle"), mathworld("Binomial Theorem", "BinomialTheorem")],
		lead: `<p>Expanding (<em>x</em> + <em>y</em>)<sup>2</sup> gives <em>x</em><sup>2</sup> + 2<em>xy</em> + <em>y</em><sup>2</sup>. Squaring again, (<em>x</em> + <em>y</em>)<sup>3</sup> = <em>x</em><sup>3</sup> + 3<em>x</em><sup>2</sup><em>y</em> + 3<em>xy</em><sup>2</sup> + <em>y</em><sup>3</sup>. The pattern in the coefficients continues for every power, and the <strong>binomial theorem</strong> states it in general:</p>
<p class="f">(<em>x</em> + <em>y</em>)<sup><em>n</em></sup> = Σ<sub><em>k</em>=0</sub><sup><em>n</em></sup> C(<em>n</em>, <em>k</em>) <em>x</em><sup><em>n</em>−<em>k</em></sup><em>y</em><sup><em>k</em></sup></p>
<p>where C(<em>n</em>, <em>k</em>) = <em>n</em>! / (<em>k</em>!(<em>n</em> − <em>k</em>)!) is the number of ways to choose <em>k</em> items from <em>n</em>.</p>
<p>Each term comes from picking <em>y</em> from exactly <em>k</em> of the <em>n</em> brackets and <em>x</em> from the rest, so the coefficient is a count of choices.</p>`,
		rest: `<h2>Pascal's triangle</h2>
<p>Write the coefficients row by row and a famous shape appears:</p>
<pre class="f">1
1  1
1  2  1
1  3  3  1
1  4  6  4  1
1  5 10 10  5  1</pre>
<p>Every entry is the sum of the two entries diagonally above it. That is exactly the identity</p>
<p class="f">C(<em>n</em>, <em>k</em>) + C(<em>n</em>, <em>k</em> + 1) = C(<em>n</em> + 1, <em>k</em> + 1)</p>
<p>which you can check with factorials, or by a counting argument: a choice of <em>k</em> + 1 items from <em>n</em> + 1 either includes the last item or it does not.</p>
<h2>Two quick consequences</h2>
<p>Set <em>x</em> = <em>y</em> = 1. Every term reduces to its coefficient, so the sum of row <em>n</em> is 2<sup><em>n</em></sup>. Set <em>y</em> = −<em>x</em> and the alternating sum of each row is zero, except for row 0. These identities are handy for checking arithmetic, and the triangle itself is a quick way to expand small powers without multiplying out.</p>`,
	},
	{
		title: "Three Trigonometric Identities You Should Be Able to Derive",
		description: "The Pythagorean identity, the angle addition formulas and the double angle formulas, each from a single picture or line of algebra.",
		section: "Geometry",
		minutes: 6,
		date: "2026-03-08",
		tags: ["trigonometry", "trigonometric identities", "unit circle", "geometry"],
		further: [wiki("List of trigonometric identities", "List_of_trigonometric_identities"), wiki("Unit circle", "Unit_circle")],
		lead: `<p>Trigonometric identities are easy to look up and easy to forget. Deriving each one takes a minute and makes it stick. Here are three that matter most.</p>
<h2>1. sin²θ + cos²θ = 1</h2>
<p>Take the unit circle: all points at distance 1 from the origin. A point on it at angle <em>θ</em> has coordinates (cos <em>θ</em>, sin <em>θ</em>). Its distance from the origin is 1, so by the distance formula cos<sup>2</sup> <em>θ</em> + sin<sup>2</sup> <em>θ</em> = 1.</p>
<p>Dividing through by cos<sup>2</sup> <em>θ</em> gives 1 + tan<sup>2</sup> <em>θ</em> = sec<sup>2</sup> <em>θ</em>; dividing by sin<sup>2</sup> <em>θ</em> gives cot<sup>2</sup> <em>θ</em> + 1 = cosec<sup>2</sup> <em>θ</em>.</p>
<h2>2. The angle addition formula for cosine</h2>`,
		rest: `<p>The formula is cos(<em>a</em> + <em>b</em>) = cos <em>a</em> cos <em>b</em> − sin <em>a</em> sin <em>b</em>.</p>
<p>One elegant proof places two triangles inside a trapezium. Put the angle <em>a</em> at the origin with a point <em>P</em> at distance 1, and the angle <em>a</em> + <em>b</em> at the origin with a point <em>Q</em> at distance cos <em>b</em> along the same first ray. Computing the area of the trapezium two ways, once as a whole and once as the sum of three triangles, gives the identity after cancelling a common factor.</p>
<p>Writing <em>a</em> + <em>b</em> as <em>a</em> − (−<em>b</em>) and using the odd and even properties of sine and cosine yields all three companion formulas for sin(<em>a</em> + <em>b</em>), cos(<em>a</em> − <em>b</em>) and sin(<em>a</em> − <em>b</em>).</p>
<h2>3. The double angle formulas</h2>
<p>Put <em>b</em> = <em>a</em> in the addition formulas:</p>
<p class="f">cos 2<em>θ</em> = cos<sup>2</sup> <em>θ</em> − sin<sup>2</sup> <em>θ</em>, and sin 2<em>θ</em> = 2 sin <em>θ</em> cos <em>θ</em></p>
<p>Using the first identity to replace sin<sup>2</sup> <em>θ</em> with 1 − cos<sup>2</sup> <em>θ</em> gives two more forms, cos 2<em>θ</em> = 2 cos<sup>2</sup> <em>θ</em> − 1 and cos 2<em>θ</em> = 1 − 2 sin<sup>2</sup> <em>θ</em>. These are the forms you need whenever a problem asks you to rewrite a squared term, for example in calculus when integrating cos<sup>2</sup> <em>x</em>.</p>
<p>Each identity here came from one idea: a unit circle, a trapezium, and a substitution. Knowing the idea is worth more than memorising the result.</p>`,
	},
	{
		title: "What a Determinant Measures",
		description: "The determinant of a matrix is a signed area. Once you see that, the rule for two by two matrices writes itself.",
		section: "Algebra",
		minutes: 5,
		date: "2026-02-11",
		tags: ["determinants", "matrices", "linear algebra"],
		further: [wiki("Determinant", "Determinant"), wiki("Matrix", "Matrix_(mathematics)"), mathworld("Determinant", "Determinant")],
		lead: `<p>A 2 × 2 matrix takes the plane to itself: it moves every point to a new point, and it does so in a way that keeps straight lines straight. The <strong>determinant</strong> is a single number that answers a simple question about that transformation: by what factor does it scale area?</p>
<p>Take the matrix with columns (<em>a</em>, <em>c</em>) and (<em>b</em>, <em>d</em>). The unit square, whose corners are (0, 0), (1, 0), (0, 1) and (1, 1), is sent to a parallelogram spanned by the two columns. Its area works out to |<em>ad</em> − <em>bc</em>|. The signed version, without the absolute value, is the determinant:</p>
<p class="f">det [[<em>a</em>, <em>b</em>], [<em>c</em>, <em>d</em>]] = <em>ad</em> − <em>bc</em></p>
<p>The sign records orientation. A positive determinant means the transformation preserves the clockwise or anticlockwise arrangement of points; a negative one means it reverses it, like a reflection in a mirror.</p>`,
		rest: `<h2>An example</h2>
<p>For the matrix [[3, 1], [2, 4]], the determinant is 3 · 4 − 1 · 2 = 10. Any shape drawn on the plane comes out with ten times its original area, and its orientation is unchanged.</p>
<h2>Why a zero determinant matters</h2>
<p>If the determinant is zero, every area is squashed to zero. The whole plane collapses onto a single line, or even onto a single point. The two columns have become multiples of each other, so they no longer point in independent directions. Such a matrix has no inverse: you cannot recover a two-dimensional picture from a one-dimensional shadow.</p>
<p>That is why the determinant appears whenever you solve simultaneous equations. Two equations in two unknowns have a unique solution exactly when the determinant of their coefficient matrix is non-zero. If it is zero, the two lines described by the equations are parallel or identical, and there is either no solution or infinitely many.</p>
<h2>Larger matrices</h2>
<p>For a 3 × 3 matrix the determinant measures volume, and for larger square matrices it measures the analogue of volume in higher dimensions. The formulas get longer, but the meaning never changes: the determinant is the factor by which the transformation scales space.</p>`,
	},
	{
		title: "Euler's Formula and the Most Beautiful Equation",
		description: "How the exponential function, imaginary numbers and trigonometry turn out to be three views of one thing.",
		section: "Calculus",
		minutes: 5,
		date: "2026-01-19",
		tags: ["Euler\'s formula", "complex numbers", "calculus"],
		further: [wiki("Euler's formula", "Euler%27s_formula"), wiki("Euler's identity", "Euler%27s_identity"), mathworld("Euler Formula", "EulerFormula")],
		lead: `<p>Often called the most beautiful equation in mathematics, <em>e</em><sup><em>i</em>π</sup> + 1 = 0 links five fundamental constants with three operations. It is a special case of <strong>Euler's formula</strong>,</p>
<p class="f"><em>e</em><sup><em>i</em>θ</sup> = cos <em>θ</em> + <em>i</em> sin <em>θ</em></p>
<p>which holds for every real number <em>θ</em>. To see why it is true, compare the power series of the three functions.</p>`,
		rest: `<p>The exponential, cosine and sine series are:</p>
<p class="f"><em>e</em><sup><em>x</em></sup> = 1 + <em>x</em> + <em>x</em><sup>2</sup>/2! + <em>x</em><sup>3</sup>/3! + ⋯</p>
<p class="f">cos <em>x</em> = 1 − <em>x</em><sup>2</sup>/2! + <em>x</em><sup>4</sup>/4! − ⋯</p>
<p class="f">sin <em>x</em> = <em>x</em> − <em>x</em><sup>3</sup>/3! + <em>x</em><sup>5</sup>/5! − ⋯</p>
<p>Now substitute <em>x</em> = <em>i</em>θ into the exponential series, remembering that <em>i</em><sup>2</sup> = −1, so <em>i</em><sup>3</sup> = −<em>i</em>, <em>i</em><sup>4</sup> = 1 and so on:</p>
<p class="f"><em>e</em><sup><em>i</em>θ</sup> = 1 + <em>i</em>θ − <em>θ</em><sup>2</sup>/2! − <em>i</em><em>θ</em><sup>3</sup>/3! + <em>θ</em><sup>4</sup>/4! + ⋯</p>
<p>Group the terms without <em>i</em> and the terms with <em>i</em>:</p>
<p class="f">(1 − <em>θ</em><sup>2</sup>/2! + <em>θ</em><sup>4</sup>/4! − ⋯) + <em>i</em>(<em>θ</em> − <em>θ</em><sup>3</sup>/3! + ⋯)</p>
<p>The first bracket is exactly cos <em>θ</em> and the second is sin <em>θ</em>. That is Euler's formula.</p>
<p>Finally set <em>θ</em> = π. Since cos π = −1 and sin π = 0, we get <em>e</em><sup><em>i</em>π</sup> = −1. Moving the 1 to the other side gives the famous equation.</p>
<h2>Why it matters</h2>
<p>Beyond its elegance, the formula turns multiplication of complex numbers into addition of angles. Multiplying two unit complex numbers adds their angles, which is the same rule as combining rotations. Electrical engineers use it every day to analyse alternating currents, writing voltages as <em>e</em><sup><em>i</em>ωt</sup> so that calculus on circuits becomes simple algebra.</p>`,
	},
	{
		title: "Expected Value, Explained With a Pair of Dice",
		description: "The long-run average of a random quantity, why it need not be a value that can actually occur, and how to compute it.",
		section: "Probability",
		minutes: 5,
		date: "2025-12-14",
		tags: ["expected value", "probability", "random variables", "statistics"],
		further: [wiki("Expected value", "Expected_value"), wiki("Random variable", "Random_variable"), mathworld("Expected Value", "ExpectedValue")],
		lead: `<p>Roll two ordinary dice and add the faces. The result can be anything from 2 to 12, but you cannot roll 7 every time, and in a single roll anything can happen. The <strong>expected value</strong> describes what happens over many rolls: it is the long-run average.</p>
<p>To compute it, multiply each possible outcome by its probability and add everything up:</p>
<p class="f"><em>E</em>[<em>X</em>] = Σ <em>x</em> · P(<em>X</em> = <em>x</em>)</p>
<p>For two dice there are 36 equally likely outcomes. The number of ways to make each total is 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1 for the totals 2 through 12.</p>`,
		rest: `<p>So the expected total is</p>
<p class="f">(2 · 1 + 3 · 2 + 4 · 3 + 5 · 4 + 6 · 5 + 7 · 6 + 8 · 5 + 9 · 4 + 10 · 3 + 11 · 2 + 12 · 1) / 36</p>
<p>The numerator is 252, and 252 / 36 = 7. On average, over thousands of rolls, the total will be very close to 7.</p>
<h2>Two properties worth remembering</h2>
<p><strong>The expected value need not be possible.</strong> The average number of children per family might be 1.7, although no family has 1.7 children. Expectation is a centre of mass, not a prediction.</p>
<p><strong>Expectation is linear.</strong> For any two random quantities, <em>E</em>[<em>X</em> + <em>Y</em>] = <em>E</em>[<em>X</em>] + <em>E</em>[<em>Y</em>], whether or not they are independent. The expected value of one die is (1 + 2 + 3 + 4 + 5 + 6) / 6 = 3.5, so the expected value of two dice is 3.5 + 3.5 = 7. That is a much shorter route to the same answer, and it works for any number of dice.</p>
<h2>When averages mislead</h2>
<p>Expected value is a good summary when outcomes are symmetric and repeated many times. It is a poor summary of a single, lopsided bet: a prize with a tiny chance of an enormous win can have the same expected value as a sure small payment, yet the two feel nothing alike. Knowing the average is the beginning of a decision, not the end.</p>`,
	},
	{
		title: "Sequences, Series and the Idea of a Limit",
		description: "What it means for a sequence to settle down, and how a repeating decimal, a paradox and a geometric series are all the same idea.",
		section: "Calculus",
		minutes: 6,
		date: "2025-11-22",
		tags: ["sequences", "series", "limits", "calculus"],
		further: [wiki("Limit of a sequence", "Limit_of_a_sequence"), wiki("Geometric series", "Geometric_series"), mathworld("Geometric Series", "GeometricSeries")],
		lead: `<p>A <strong>sequence</strong> is an ordered list of numbers: 1/2, 1/4, 1/8, 1/16, and so on. A <strong>series</strong> is what you get by adding the terms of a sequence up. The question at the heart of both is the same: what happens in the long run?</p>
<p>A sequence <em>a</em><sub><em>n</em></sub> <strong>converges</strong> to a limit <em>L</em> if its terms eventually stay within any distance you choose of <em>L</em>. The sequence 1/2<sup><em>n</em></sup> converges to 0: past a certain point every term is smaller than one millionth, then one billionth, and so on without end.</p>
<p>Zeno of Elea expressed the puzzle two and a half thousand years ago: to cross a room you must first cross half of it, then half of what remains, then half of that, forever. There are infinitely many steps. Does the journey ever finish?</p>`,
		rest: `<h2>The geometric series</h2>
<p>The distance travelled is 1/2 + 1/4 + 1/8 + ⋯. This is a <strong>geometric series</strong>: each term is a fixed multiple, here 1/2, of the one before. For a first term <em>a</em> and ratio <em>r</em> with |<em>r</em>| &lt; 1, the sum of infinitely many terms is</p>
<p class="f"><em>a</em> + <em>ar</em> + <em>ar</em><sup>2</sup> + ⋯ = <em>a</em> / (1 − <em>r</em>)</p>
<p>To see why, call the sum <em>S</em> and multiply by <em>r</em>: <em>rS</em> = <em>ar</em> + <em>ar</em><sup>2</sup> + ⋯. Then <em>S</em> − <em>rS</em> = <em>a</em>, because every term except the first cancels. So <em>S</em> = <em>a</em> / (1 − <em>r</em>).</p>
<p>With <em>a</em> = 1/2 and <em>r</em> = 1/2 the sum is (1/2) / (1/2) = 1. The infinitely many steps add up to exactly the width of the room, so the journey does finish.</p>
<h2>Is 0.999… equal to 1?</h2>
<p>Yes, and the geometric series is the reason. The repeating decimal is 9/10 + 9/100 + 9/1000 + ⋯, a geometric series with <em>a</em> = 9/10 and <em>r</em> = 1/10. Its sum is (9/10) / (1 − 1/10) = (9/10) / (9/10) = 1. The two expressions are different names for the same number.</p>
<p>If |<em>r</em>| ≥ 1 the terms do not shrink, the partial sums never settle, and the series <strong>diverges</strong>: 1 + 2 + 4 + 8 + ⋯ grows without bound. The condition on the ratio is what separates a finite answer from no answer at all.</p>`,
	},
	{
		title: "Vectors, Dot Products and the Angle Between Two Lines",
		description: "A single formula that turns geometry into arithmetic: the dot product, its meaning, and how to test for a right angle.",
		section: "Geometry",
		minutes: 5,
		date: "2025-10-30",
		tags: ["vectors", "dot product", "geometry"],
		further: [wiki("Dot product", "Dot_product"), wiki("Euclidean vector", "Euclidean_vector"), mathworld("Dot Product", "DotProduct")],
		lead: `<p>A <strong>vector</strong> is a quantity with both size and direction, such as a displacement of 3 steps east and 4 steps north, written (3, 4). Its length, or <strong>magnitude</strong>, comes from the Pythagorean theorem: √(3<sup>2</sup> + 4<sup>2</sup>) = 5.</p>
<p>The most useful operation on two vectors is the <strong>dot product</strong>. For vectors <em>u</em> = (<em>a</em>, <em>b</em>) and <em>v</em> = (<em>c</em>, <em>d</em>) it is the number</p>
<p class="f"><em>u</em> · <em>v</em> = <em>ac</em> + <em>bd</em></p>
<p>Multiply matching coordinates and add. For (3, 4) · (4, −3) the answer is 12 − 12 = 0.</p>
<p>That zero is not a coincidence. The dot product has a second formula that reveals its geometric meaning:</p>
<p class="f"><em>u</em> · <em>v</em> = |<em>u</em>| |<em>v</em>| cos <em>θ</em></p>
<p>where <em>θ</em> is the angle between the two vectors.</p>`,
		rest: `<h2>Right angles</h2>
<p>Since the lengths are positive, the dot product is zero exactly when cos <em>θ</em> = 0, which happens at <em>θ</em> = 90°. So two vectors are perpendicular if and only if their dot product is zero. The vectors (3, 4) and (4, −3) meet at a right angle.</p>
<p>This gives a quick test for perpendicular lines. A line with slope 3/4 has direction vector (4, 3); swapping the coordinates and changing one sign gives (3, −4), and (4, 3) · (3, −4) = 12 − 12 = 0. The slopes multiply to −1, which is the familiar rule from coordinate geometry.</p>
<h2>The angle between two vectors</h2>
<p>Solve the second formula for the angle:</p>
<p class="f">cos <em>θ</em> = (<em>u</em> · <em>v</em>) / (|<em>u</em>| |<em>v</em>|)</p>
<p>For <em>u</em> = (1, 0) and <em>v</em> = (1, 1), the dot product is 1 and the lengths are 1 and √2, so cos <em>θ</em> = 1/√2 and <em>θ</em> = 45°.</p>
<p>The dot product always lies between −|<em>u</em>||<em>v</em>| and |<em>u</em>||<em>v</em>|. A positive value means the vectors point in roughly the same direction, a negative value means they oppose each other, and zero means they are at right angles. In physics the same quantity appears as work: the work done by a force is its dot product with the displacement, because only the part of the force along the motion counts.</p>`,
	},
	{
		title: "The Mean, the Median and When to Use Each",
		description: "Two ways of describing the centre of a set of numbers, and why one of them hardly moves when a single extreme value is added.",
		section: "Probability",
		minutes: 4,
		date: "2025-09-25",
		tags: ["mean", "median", "summary statistics", "statistics"],
		further: [wiki("Average", "Average"), wiki("Median", "Median"), mathworld("Mean", "Mean")],
		lead: `<p>Given a list of numbers, what single value best describes it? The two most common answers are the <strong>mean</strong> and the <strong>median</strong>, and they answer subtly different questions.</p>
<p>The mean is the ordinary average: add the values and divide by how many there are. The median is the middle value once the numbers are sorted; with an even count, it is the average of the two middle ones.</p>
<p>For the list 4, 8, 15, 16, 23 the mean is (4 + 8 + 15 + 16 + 23) / 5 = 13.2 and the median is 15. The numbers are close, and either summary is reasonable.</p>`,
		rest: `<h2>One number changes everything</h2>
<p>Now add 400 to the list. The mean leaps to (66 + 400) / 6 ≈ 77.7, yet the median moves only to 15.5. The mean is pulled strongly towards an extreme value; the median hardly changes.</p>
<p>This is why incomes and house prices are usually reported as medians. A handful of very large values would make the mean look far higher than the typical experience, while the median continues to describe the person or property in the middle of the distribution.</p>
<h2>Choosing a summary</h2>
<p>Use the mean when the data are fairly symmetric and you care about totals. The mean has the useful property that it is the value from which the sum of squared differences is smallest, and multiplying it by the count recovers the total.</p>
<p>Use the median when the data are skewed or contain extreme values, or when you want a statement like "half of all values are below this". The median is also unaffected by changing a value without crossing another one, which makes it robust.</p>
<p>Neither is wrong. A good report often gives both, and when the mean and the median differ a great deal, that difference itself is the most informative fact about the data.</p>`,
	},
	{
		title: "Logarithms Are Just Exponents, Backwards",
		description: "The definition of a logarithm in one sentence, the three rules that follow from it, and a practical example from chemistry.",
		section: "Algebra",
		minutes: 5,
		date: "2025-08-16",
		tags: ["logarithms", "exponents", "algebra"],
		further: [wiki("Logarithm", "Logarithm"), wiki("pH", "PH"), mathworld("Logarithm", "Logarithm")],
		lead: `<p>Ask "what power do I raise 10 to in order to get 1000?" The answer is 3, because 10<sup>3</sup> = 1000. A <strong>logarithm</strong> is simply a name for that answer: log<sub>10</sub>(1000) = 3.</p>
<p>In general, log<sub><em>b</em></sub>(<em>x</em>) is the exponent to which the base <em>b</em> must be raised to produce <em>x</em>. Read the logarithm as a question and it stops being mysterious.</p>
<p>Because logarithms are exponents, the rules of exponents translate directly into rules for logarithms.</p>
<h2>The three rules</h2>`,
		rest: `<p>When you multiply powers with the same base you add the exponents: <em>b</em><sup><em>m</em></sup> · <em>b</em><sup><em>n</em></sup> = <em>b</em><sup><em>m</em>+<em>n</em></sup>. In logarithms, this becomes the <strong>product rule</strong>:</p>
<p class="f">log<sub><em>b</em></sub>(<em>xy</em>) = log<sub><em>b</em></sub>(<em>x</em>) + log<sub><em>b</sub></sub>(<em>y</em>)</p>
<p>Division of powers subtracts exponents, which gives log<sub><em>b</em></sub>(<em>x</em>/<em>y</em>) = log<sub><em>b</em></sub>(<em>x</em>) − log<sub><em>b</em></sub>(<em>y</em>). And raising a power to a power multiplies the exponents, so</p>
<p class="f">log<sub><em>b</em></sub>(<em>x</em><sup><em>p</em></sup>) = <em>p</em> · log<sub><em>b</em></sub>(<em>x</em>)</p>
<p>These three identities are the whole toolkit. They are also the reason logarithms were invented: they turn multiplication into addition, which historically made it possible to do long calculations by hand with tables.</p>
<h2>A practical example</h2>
<p>Chemists measure acidity with the pH scale, defined as pH = −log<sub>10</sub>[H<sup>+</sup>], where [H<sup>+</sup>] is the concentration of hydrogen ions in moles per litre. Pure water has [H<sup>+</sup>] = 10<sup>−7</sup>, so its pH is 7. Lemon juice has about 10<sup>−2</sup>, giving pH 2.</p>
<p>Notice what the scale does to the comparison. Lemon juice has 100&nbsp;000 times the hydrogen ion concentration of water, yet on the pH scale the two differ only by five units. That compression of huge ratios into small numbers is exactly what logarithms do, and it is why they appear whenever quantities range over many orders of magnitude, from earthquake magnitudes to sound levels.</p>`,
	},
	{
		title: "How Binary Numbers Work",
		description: "Why computers count in base two, how to convert between binary and decimal, and how a few bits grow into bytes, hexadecimal and negative numbers.",
		section: "Computer science",
		minutes: 5,
		date: "2025-07-21",
		tags: ["binary", "number bases", "bits and bytes", "hexadecimal", "two's complement"],
		further: [wiki("Binary number", "Binary_number"), wiki("Hexadecimal", "Hexadecimal")],
		lead: `<p>We write numbers with ten digits, 0 through 9, probably because that is how many fingers we have. The choice is a convention, not a law. A computer stores each unit of information in a switch that is either off or on, so for a computer the natural convention uses only two digits, 0 and 1. Numbers written this way are called <strong>binary</strong> numbers.</p>
<p>In base ten, each place is worth ten times the one to its right. In base two, each place is worth twice the one to its right, so the places are 1, 2, 4, 8, 16 and so on. To read a binary number, add up the places that hold a 1:</p>
<p class="f">1011<sub>2</sub> = 1 · 8 + 0 · 4 + 1 · 2 + 1 · 1 = 11</p>
<p>The subscript 2 is there to remind you which base the digits are written in. A binary digit is called a <strong>bit</strong>.</p>`,
		rest: `<h2>Converting from decimal</h2>
<p>To write a decimal number in binary, divide it by 2 and keep the remainder. Then divide the quotient by 2, keep that remainder, and continue until the quotient is 0. The remainders, read from the last one back to the first, are the binary digits.</p>
<p class="f">45 ÷ 2 = 22 remainder 1<br>22 ÷ 2 = 11 remainder 0<br>11 ÷ 2 = 5 remainder 1<br>5 ÷ 2 = 2 remainder 1<br>2 ÷ 2 = 1 remainder 0<br>1 ÷ 2 = 0 remainder 1</p>
<p>Reading the remainders upwards gives 101101<sub>2</sub>. Check it: 32 + 8 + 4 + 1 = 45.</p>
<h2>Bytes and hexadecimal</h2>
<p>Bits are grouped into bytes of eight. With eight bits there are 2<sup>8</sup> = 256 different patterns, enough to store one character of text or a whole number from 0 to 255. Longer strings of bytes store larger things: two bytes hold 65&nbsp;536 values, four bytes hold a little over four billion, and each extra byte multiplies the count by 256 again.</p>
<p>Long binary strings are tiring to read, so programmers write them in <strong>hexadecimal</strong>, base sixteen. One hexadecimal digit stands for exactly four bits, because 16 = 2<sup>4</sup>. The sixteen digits are 0 to 9 followed by A to F for ten through fifteen. The byte 11111111 is written FF, and 101101 is written 2D.</p>
<h2>Negative numbers</h2>
<p>A pattern of bits has no sign attached, so a convention is needed for negative numbers. The usual one is <strong>two's complement</strong>: to negate a number, flip every bit and add 1. In eight bits, 5 is 00000101. Flipping gives 11111010, and adding 1 gives 11111011, which stands for −5.</p>
<p>The convention works because addition can then ignore the sign entirely. Adding 5 and −5 in eight bits gives 1&nbsp;00000000, and the ninth bit simply falls off the end, leaving 0. The price is that the largest number eight bits can hold is now 127 and the smallest is −128, because the top bit is doing double duty as the sign.</p>`,
	},
	{
		title: "Big-O Notation: Counting Steps Instead of Seconds",
		description: "How computer scientists describe how fast an algorithm is without mentioning any particular computer, from constant time to the rates that make a problem hopeless.",
		section: "Computer science",
		minutes: 6,
		date: "2025-06-10",
		tags: ["algorithms", "big-O notation", "complexity", "binary search", "running time"],
		further: [wiki("Big-O notation", "Big_O_notation"), wiki("Binary search algorithm", "Binary_search_algorithm")],
		lead: `<p>Asked how long a program takes to run, the honest answer is "it depends on the computer". A faster processor finishes sooner. Computer scientists therefore avoid seconds altogether and ask a different question: as the input grows, how does the number of basic steps grow? The answer is written in <strong>big-O notation</strong>.</p>
<p>Suppose you search a list of <em>n</em> items for a value by looking at each one in turn. In the worst case you inspect every item, so the work is at most <em>n</em> comparisons. The algorithm is said to run in <strong>linear time</strong>, written O(<em>n</em>). Reading the third item of an array takes the same number of steps whether the array holds ten items or ten million: that is <strong>constant time</strong>, O(1).</p>
<p>The notation deliberately drops constants and small terms. An algorithm that performs 3<em>n</em> + 7 steps is also O(<em>n</em>), because for large <em>n</em> the difference between 3<em>n</em> and <em>n</em> is a fixed factor, while the difference between <em>n</em> and <em>n</em><sup>2</sup> grows without limit.</p>`,
		rest: `<h2>The common classes</h2>
<p>In order from slowest-growing to fastest:</p>
<p class="f">O(1) &lt; O(log <em>n</em>) &lt; O(<em>n</em>) &lt; O(<em>n</em> log <em>n</em>) &lt; O(<em>n</em><sup>2</sup>) &lt; O(2<sup><em>n</em></sup>)</p>
<p>Constant time does not grow at all. Logarithmic time grows very slowly indeed: binary search, which we will see in a moment, needs one extra step each time the input doubles. Linear time grows in proportion to the input. Linearithmic time, <em>n</em> log <em>n</em>, is the cost of an efficient sort. Quadratic time is the cost of comparing every pair of items, and exponential time means that adding one item doubles the work.</p>
<h2>Binary search</h2>
<p>Given a sorted list, binary search looks at the middle item. If that is the target, the search is over. If the target is smaller, it repeats on the left half; if larger, on the right half. Each step discards half of what remains.</p>
<p>How many steps can that take? After <em>k</em> steps, at most <em>n</em> / 2<sup><em>k</em></sup> items remain. The search must end once that is less than one, which happens when 2<sup><em>k</em></sup> is at least <em>n</em>, that is <em>k</em> ≥ log<sub>2</sub> <em>n</em>. So binary search runs in O(log <em>n</em>) time.</p>
<h2>Why it matters</h2>
<p>Imagine a computer performing a hundred million steps per second, and a list of one million items.</p>
<p class="f">log<sub>2</sub> <em>n</em> ≈ 20 steps: instant<br><em>n</em> = 1&nbsp;000&nbsp;000 steps: 0.01 seconds<br><em>n</em> log<sub>2</sub> <em>n</em> ≈ 20&nbsp;000&nbsp;000 steps: 0.2 seconds<br><em>n</em><sup>2</sup> = 10<sup>12</sup> steps: about 3 hours<br>2<sup><em>n</em></sup> steps: far longer than the age of the universe</p>
<p>The first three are all perfectly usable, and the notation does not distinguish them further. The last two are useless at this size, no matter how good the hardware. Knowing which class an algorithm belongs to tells you whether it is worth writing at all, before a single line has been measured.</p>`,
	},
	{
		title: "Recursion: Functions That Call Themselves",
		description: "A function that solves a problem by solving a smaller copy of the same problem needs only two parts: a base case and a recursive step. They are the same two parts as a proof by induction.",
		section: "Computer science",
		minutes: 6,
		date: "2025-05-06",
		tags: ["recursion", "programming", "call stack", "factorial", "memoization"],
		further: [
			wiki("Recursion (computer science)", "Recursion_(computer_science)"),
			{ label: "Functions (MDN Web Docs)", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Functions" }
		],
		lead: `<p>A <strong>recursive</strong> function is one that calls itself. That sounds circular, and it would be if the function always called itself. The trick is that each call works on a slightly smaller problem, until the problem is small enough to answer directly.</p>
<p>Every recursive function has two parts. The <strong>base case</strong> is an input small enough to answer without recursing. The <strong>recursive step</strong> solves the problem by combining a smaller copy of the same problem with a little extra work. If you have read about proof by induction, the shape will be familiar: a starting case, and a rule that extends it.</p>
<h2>Factorial</h2>
<p>The factorial of <em>n</em>, written <em>n</em>!, is the product of every whole number from 1 to <em>n</em>. It has a natural recursive definition: 0! = 1, and <em>n</em>! = <em>n</em> · (<em>n</em> − 1)!. In code:</p>
<p class="f">function factorial(n) {<br>&nbsp;&nbsp;if (n === 0) return 1;&nbsp;&nbsp;&nbsp;&nbsp;// base case<br>&nbsp;&nbsp;return n * factorial(n - 1);&nbsp;// recursive step<br>}</p>
<p>Calling factorial(4) produces a chain of calls: factorial(4) needs factorial(3), which needs factorial(2), which needs factorial(1), which needs factorial(0). That last call returns 1 immediately, and the results multiply their way back up: 1, then 1, then 2, then 6, then 24.</p>`,
		rest: `<h2>The call stack</h2>
<p>While the chain is running, the computer must remember where to return after each call. It keeps these pending calls on the <strong>call stack</strong>: each call pushes a new frame holding its own value of <em>n</em>, and each return pops one off. A function that recurses too deeply runs out of stack, which is why every recursive function needs a base case that is actually reachable.</p>
<h2>When recursion is wasteful</h2>
<p>The Fibonacci numbers are defined by F(0) = 0, F(1) = 1 and F(<em>n</em>) = F(<em>n</em> − 1) + F(<em>n</em> − 2). Writing that definition as a recursive function is tempting, and slow. To compute F(5) it makes 15 calls in total, because F(3) is computed twice and F(2) three times, and the duplication grows at every level.</p>
<p>The fix is <strong>memoization</strong>: record each result the first time it is computed and reuse it afterwards. With a table of remembered values the same function makes about <em>n</em> calls instead of exponentially many. The recursion has not changed; it has simply stopped repeating itself.</p>
<h2>Recursion or loops?</h2>
<p>Anything written recursively can be rewritten with a loop, and iterative versions are usually faster because they avoid the stack. Recursion earns its place when the problem itself is recursive: a file inside a folder inside a folder, a branch of a tree, a sentence made of clauses made of sentences. There the recursive version is shorter, easier to check, and closer to the way the problem is described.</p>`,
	},
	{
		title: "Two Ways to Sort: Bubble Sort and Merge Sort",
		description: "A simple sorting method compared with a clever one. Counting the comparisons shows why one takes time proportional to n squared and the other to n log n.",
		section: "Computer science",
		minutes: 6,
		date: "2025-04-02",
		tags: ["sorting", "algorithms", "bubble sort", "merge sort", "complexity"],
		further: [
			wiki("Merge sort", "Merge_sort"),
			wiki("Bubble sort", "Bubble_sort"),
			{ label: "Array.prototype.sort() (MDN Web Docs)", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/sort" }
		],
		lead: `<p>Sorting is the problem of putting a list in order, and there are many ways to do it. Comparing two of them shows what a difference an idea makes. The first, <strong>bubble sort</strong>, is the method most people would invent. The second, <strong>merge sort</strong>, is one that most people would not.</p>
<p>Measure both by the number of comparisons of two items they make, because that is the work that grows when the list grows.</p>
<h2>Bubble sort</h2>
<p>Walk along the list from left to right. Whenever two neighbours are in the wrong order, swap them, then carry on. At the end of the pass the largest item has bubbled up to the last position, because every time it met a smaller item it moved one place right. Repeat the pass on the part of the list that is still unsorted. After at most <em>n</em> − 1 passes the whole list is in order.</p>`,
		rest: `<p class="f">5 1 4 2<br>1 5 4 2&nbsp;&nbsp;(swap 5 and 1)<br>1 4 5 2&nbsp;&nbsp;(swap 5 and 4)<br>1 4 2 5&nbsp;&nbsp;(swap 5 and 2: 5 is in place)</p>
<p>The next pass ends with 4 in place, and the third with 2. The first pass over <em>n</em> items compares <em>n</em> − 1 pairs, the second <em>n</em> − 2, and so on. The total is</p>
<p class="f">(<em>n</em> − 1) + (<em>n</em> − 2) + ⋯ + 2 + 1 = <em>n</em>(<em>n</em> − 1) / 2</p>
<p>which is proportional to <em>n</em><sup>2</sup>. Bubble sort is an O(<em>n</em><sup>2</sup>) algorithm.</p>
<h2>Merge sort</h2>
<p>Merge sort takes a different approach. Split the list in half, sort each half, then <strong>merge</strong> the two sorted halves. Sorting each half is done the same way, by splitting again, until a piece holds one item, which is sorted by definition.</p>
<p>Merging is simple. Keep a finger on the start of each half, compare the two items under the fingers, and copy the smaller one across. Advance that finger and repeat until both halves are used up. Merging 3&nbsp;7&nbsp;9 with 2&nbsp;4&nbsp;8 gives 2&nbsp;3&nbsp;4&nbsp;7&nbsp;8&nbsp;9 after at most five comparisons, and every item is copied exactly once, so merging <em>n</em> items takes time proportional to <em>n</em>.</p>
<h2>Counting again</h2>
<p>Each level of splitting does work proportional to <em>n</em> in total, because every item is merged once at that level. The number of levels is the number of times <em>n</em> can be halved before reaching one item, which is log<sub>2</sub> <em>n</em>. So merge sort does about <em>n</em> log<sub>2</sub> <em>n</em> comparisons in total.</p>
<p class="f"><em>n</em> = 1&nbsp;000&nbsp;000<br>bubble sort: about 5 × 10<sup>11</sup> comparisons<br>merge sort: about 2 × 10<sup>7</sup> comparisons</p>
<p>That is a factor of more than twenty thousand, from one change of method.</p>
<p>Bubble sort is not useless. If a pass makes no swaps the list is already in order, so on a list that is nearly sorted it can finish in a single pass, which is its best case. The sort routines built into Python and other languages mix methods in this way, using a simple approach for short runs and a divide-and-conquer one for everything else.</p>`,
	},
	{
		title: "Hash Tables: Looking Something Up Without Searching",
		description: "A hash function turns a key into a position, which is why a dictionary or a set can find an item in a single step on average. Collisions, and how to handle them.",
		section: "Computer science",
		minutes: 5,
		date: "2025-03-04",
		tags: ["hash tables", "data structures", "hash functions", "dictionaries", "algorithms"],
		further: [
			wiki("Hash table", "Hash_table"),
			{ label: "Dictionaries (Python documentation)", url: "https://docs.python.org/3/tutorial/datastructures.html" }
		],
		lead: `<p>A dictionary in a programming language lets you look up a value by its key: <code>scores["alice"]</code> returns a number at once, even when the dictionary holds a million entries. No search through the entries takes place. The data structure that makes this possible is the <strong>hash table</strong>.</p>
<p>The idea is to compute where an item belongs instead of looking for it. A <strong>hash function</strong> takes a key and returns a number. Dividing that number by the size of the table and keeping the remainder gives an index into an array:</p>
<p class="f">index = hash(key) mod <em>m</em></p>
<p>where <em>m</em> is the number of slots. To store a value, compute the index and put the value in that slot. To find it again, compute the same index and read the slot. Both operations take one step.</p>`,
		rest: `<h2>What makes a good hash function</h2>
<p>The same key must always produce the same number, or items would be lost. The function must be fast to compute, since it runs on every lookup. And different keys should spread evenly over the slots, because a function that sends many keys to the same slot makes the table slow.</p>
<p>For strings, a simple choice treats the characters as digits in a number. Starting from zero, multiply by a small constant and add each character's code in turn:</p>
<p class="f"><em>h</em> = (<em>h</em> · 31 + character code) mod <em>m</em></p>
<p>With a table of <em>m</em> slots and a decent hash function, <em>m</em> keys are scattered roughly evenly, with about one key per slot.</p>
<h2>Collisions</h2>
<p>Two different keys can still land in the same slot. This is a <strong>collision</strong>, and every hash table needs a policy for it. With <strong>chaining</strong>, each slot holds a short list of all the items that hashed there, and a lookup searches only that list. With <strong>open addressing</strong>, an item that finds its slot taken moves to the next free slot, according to some fixed rule, and lookups follow the same rule.</p>
<p>Collisions become more common as the table fills. The fraction of slots in use is called the <strong>load factor</strong>. When it passes a threshold, commonly around three quarters, the table is rebuilt with twice as many slots and every item is inserted again. The cost of that rebuild is spread over all the operations that made it necessary, so lookups still take constant time on average.</p>
<h2>Limits and uses</h2>
<p>The worst case is that every key hashes to the same slot, and the table degenerates into a single list searched from the start. Good hash functions make this unlikely for ordinary data. In return for that risk, hash tables give average constant-time insertion, deletion and lookup, which is why they sit behind dictionaries, sets, database indexes and caches in almost every piece of software.</p>`,
	},
	{
		title: "Boolean Logic: AND, OR, NOT and the Circuits They Build",
		description: "The algebra of true and false values that George Boole set out in the 1800s, its three basic operations, De Morgan's laws, and how the same rules describe logic gates.",
		section: "Computer science",
		minutes: 6,
		date: "2025-02-08",
		tags: ["logic", "boolean algebra", "logic gates", "truth tables", "digital circuits"],
		further: [wiki("Boolean algebra", "Boolean_algebra"), wiki("Logic gate", "Logic_gate"), wiki("NAND logic", "NAND_logic")],
		lead: `<p>In 1854 George Boole published <em>An Investigation of the Laws of Thought</em>, a book describing reasoning as a kind of algebra. Instead of numbers, his variables stand for truth values, and instead of addition and multiplication he used operations on <strong>true</strong> and <strong>false</strong>. Nearly a century later the same algebra turned out to describe exactly the behaviour of electrical switches, and it is now the basis of every digital circuit.</p>
<p>Three operations are enough. <strong>AND</strong>, written ∧, is true only when both inputs are true. <strong>OR</strong>, written ∨, is true when at least one input is true. <strong>NOT</strong>, written ¬, reverses its single input. Each operation is defined completely by a <strong>truth table</strong>:</p>
<p class="f"><em>A</em>&nbsp;&nbsp;<em>B</em>&nbsp;&nbsp;|&nbsp;&nbsp;<em>A</em> ∧ <em>B</em>&nbsp;&nbsp;&nbsp;<em>A</em> ∨ <em>B</em><br>0&nbsp;&nbsp;0&nbsp;&nbsp;|&nbsp;&nbsp;&nbsp;0&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;0<br>0&nbsp;&nbsp;1&nbsp;&nbsp;|&nbsp;&nbsp;&nbsp;0&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;1<br>1&nbsp;&nbsp;0&nbsp;&nbsp;|&nbsp;&nbsp;&nbsp;0&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;1<br>1&nbsp;&nbsp;1&nbsp;&nbsp;|&nbsp;&nbsp;&nbsp;1&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;1</p>
<p>Here 1 stands for true and 0 for false. You already use these operations when you search: the query <code>python AND snake NOT monty</code> is a Boolean expression.</p>`,
		rest: `<h2>De Morgan's laws</h2>
<p>Two identities connect the operations. Saying "not both" is the same as saying "at least one of them is false", and saying "neither" is the same as "both are false":</p>
<p class="f">¬(<em>A</em> ∧ <em>B</em>) = ¬<em>A</em> ∨ ¬<em>B</em><br>¬(<em>A</em> ∨ <em>B</em>) = ¬<em>A</em> ∧ ¬<em>B</em></p>
<p>Both can be checked by trying all four combinations of inputs. They matter in practice because they let any circuit be rebuilt from a different set of parts, and because people get them wrong: the negation of "the login is valid and the account is active" is not "the login is invalid and the account is inactive", but "the login is invalid or the account is inactive".</p>
<h2>From algebra to gates</h2>
<p>A <strong>logic gate</strong> is a small circuit whose output voltage represents one Boolean operation on its inputs. An AND gate outputs a high voltage only when both inputs are high, and so on. Gates are built from a handful of transistors, and millions of gates together make a processor.</p>
<p>One gate is enough on its own. <strong>NAND</strong> means "not AND": it outputs 0 only when both inputs are 1. Every other operation can be built from it:</p>
<p class="f">¬<em>A</em> = <em>A</em> NAND <em>A</em><br><em>A</em> ∧ <em>B</em> = (<em>A</em> NAND <em>B</em>) NAND (<em>A</em> NAND <em>B</em>)<br><em>A</em> ∨ <em>B</em> = (<em>A</em> NAND <em>A</em>) NAND (<em>B</em> NAND <em>B</em>)</p>
<p>The first line works because <em>A</em> ∧ <em>A</em> = <em>A</em>. The second applies NOT to the result of a NAND. The third line is De Morgan's first law applied to ¬<em>A</em> and ¬<em>B</em>.</p>
<h2>Adding two bits</h2>
<p>Gates combine into circuits with more interesting behaviour. To add two bits <em>A</em> and <em>B</em>, the sum digit is 1 when exactly one input is 1, which is the <strong>exclusive or</strong> operation, XOR. The carry digit is 1 only when both inputs are 1, which is AND. Using the identities above, XOR itself is</p>
<p class="f"><em>A</em> XOR <em>B</em> = (<em>A</em> ∨ <em>B</em>) ∧ ¬(<em>A</em> ∧ <em>B</em>)</p>
<p>so the whole adder is a circuit of a few NAND gates. This <strong>half adder</strong> is the smallest piece of arithmetic hardware, and chains of such adders do all the addition a computer performs.</p>`,
	},
	{
		title: "Why 0.1 + 0.2 Is Not 0.3",
		description: "Computers store fractions in binary, and one tenth has no exact binary form. What every programmer should know about rounding error in floating-point arithmetic.",
		section: "Computer science",
		minutes: 5,
		date: "2025-01-14",
		tags: ["floating point", "binary", "rounding error", "numerical analysis", "programming"],
		further: [wiki("Double-precision floating-point format", "Double-precision_floating-point_format"), wiki("Floating-point arithmetic", "Floating-point_arithmetic")],
		lead: `<p>Ask a computer to add 0.1 and 0.2 and compare the result with 0.3, and the answer comes back false. The sum is printed as 0.30000000000000004. The computer is not broken; it is doing exactly what it was told, and the reason lies in the same binary arithmetic described in the article about binary numbers on this site.</p>
<p>A computer stores a fractional number in binary. Just as a third has no exact decimal form (0.3333…), many simple decimal fractions have no exact binary form. One tenth in binary is</p>
<p class="f">0.1<sub>10</sub> = 0.000110011001100110011…<sub>2</sub></p>
<p>with the block 0011 repeating forever. The pattern must be cut off somewhere, and the cut introduces a small error.</p>`,
		rest: `<h2>How a number is stored</h2>
<p>The standard format, used by almost every programming language for a value of type <code>double</code>, has 64 bits: one for the sign, eleven for the exponent and fifty-two for the fraction. The number is written in scientific notation, as 1.<em>f</em> × 2<sup><em>e</em></sup>, where the <em>f</em> part is a binary fraction. Because the leading digit is always 1 it does not need to be stored, so the fraction in fact has 53 bits of precision.</p>
<p>With 53 bits, the stored value of 0.1 is the nearest of the representable numbers to one tenth. It is very close, but it is not exact, and neither is the stored value of 0.2. Adding the two stored values produces a result that is again rounded to the nearest representable number, and this time the nearest one is not the stored value of 0.3.</p>
<h2>When it matters</h2>
<p>The error in each operation is tiny, roughly one part in 10<sup>16</sup>, so most calculations are unaffected. The problems start in three situations.</p>
<p><strong>Exact comparison.</strong> Two results that should be equal may differ in their last digits. Compare with a tolerance instead, by testing whether the absolute difference is below a small threshold.</p>
<p><strong>Repeated accumulation.</strong> Adding many small numbers to a large one loses the small ones a few digits at a time. Summing a long list is more accurate from smallest to largest, or with a compensated summation algorithm.</p>
<p><strong>Money.</strong> A bank balance must be exact. Store amounts as whole numbers of cents, or use a decimal type provided for the purpose, never as floating point.</p>
<h2>Whole numbers</h2>
<p>Integers are stored exactly as long as they fit in 53 bits, which covers every whole number up to 2<sup>53</sup>, about nine quadrillion. Beyond that, even whole numbers start to skip values: in this format 2<sup>53</sup> + 1 is stored as 2<sup>53</sup>, because there is no longer a bit for the final 1.</p>`,
	},
];

const SECTIONS: readonly Section[] = ["Algebra", "Geometry", "Calculus", "Probability", "Number theory", "Computer science"];

const esc = (text: string) =>
	text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The static site's own icon, drawn inline so the page needs no request for it. */
export const BLOG_FAVICON =
	"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%2314171f'/%3E%3Ctext x='16' y='24' font-size='22' text-anchor='middle' fill='%237cc4ff' font-family='Georgia,serif'%3E%CF%80%3C/text%3E%3C/svg%3E";

const STYLE = `:root{color-scheme:dark;--bg:#14171f;--text:#e6e9f2;--muted:#9aa4b8;--accent:#7cc4ff;--card:#1b2030;--line:#2a3145}*{box-sizing:border-box}html{background:var(--bg);color:var(--text);font:17px/1.65 Georgia,"Times New Roman",serif;-webkit-text-size-adjust:100%}body{margin:0;min-height:100vh}a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}.skip{position:absolute;left:-999px;top:0}.skip:focus{left:8px;top:8px;background:var(--card);padding:8px 12px;z-index:2}.site-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:12px 24px;max-width:66rem;margin:0 auto;padding:20px 16px;border-bottom:1px solid var(--line)}.brand{font:700 1.3rem/1.2 Georgia,serif;color:var(--text)}.site-head nav{display:flex;flex-wrap:wrap;gap:16px;font:15px/1.4 system-ui,sans-serif}.layout{display:grid;grid-template-columns:minmax(0,1fr) 16rem;gap:32px;max-width:66rem;margin:0 auto;padding:32px 16px}.post h1{font-size:2rem;line-height:1.2;margin:8px 0 16px}.post h2{font-size:1.35rem;line-height:1.3;margin:28px 0 8px}.meta,.tags,.site-foot,.side h2{color:var(--muted);font:14px/1.5 system-ui,sans-serif}.post p{margin:0 0 14px}.post code{font:1em/1.5 ui-monospace,Menlo,Consolas,monospace;background:var(--card);padding:1px 5px;border-radius:4px}.f{display:block;padding:10px 14px;margin:14px 0;overflow-x:auto;text-align:center;background:var(--card);border-radius:6px;font-style:normal}.ad{margin:24px 0}.ad iframe{display:block;margin:auto;border:0}.side h2{font-weight:700;letter-spacing:.04em;text-transform:uppercase;margin:0 0 12px}.side ul{list-style:none;margin:0 0 24px;padding:0}.side li{margin:0 0 12px;font-size:15px;line-height:1.45}.site-foot{max-width:66rem;margin:0 auto;padding:24px 16px 40px;border-top:1px solid var(--line)}.cards{list-style:none;margin:0;padding:0}.cards li{margin:0 0 24px}.cards h2{font-size:1.3rem;margin:0 0 4px}.cards p{margin:0 0 6px}@media (max-width:50rem){.layout{grid-template-columns:minmax(0,1fr)}.side{border-top:1px solid var(--line);padding-top:16px}}.taglist{display:flex;flex-wrap:wrap;gap:8px;list-style:none;margin:0 0 24px;padding:0}.taglist a{display:inline-block;padding:2px 10px;border:1px solid var(--line);border-radius:999px;font:13px/1.5 system-ui,sans-serif;color:var(--muted)}.taglist a:hover{color:var(--accent);text-decoration:none;border-color:var(--accent)}.taglist li{margin:0}.post .taglist{margin:8px 0 20px}.reading{margin:0 0 14px;padding-left:20px}.reading li{margin:0 0 6px}.site-foot .lic{max-width:64ch}.js .site-head,.js .layout,.js .site-foot,.js .skip{display:none}`;

/** Relative link from one route directory to another route's document. */
export function routeLink(from: string, to: string): string {
	const base = from ? from.split("/") : [];
	// Link to the explicit document so the page also works on directory-less hosts.
	const target = [...(to ? to.split("/") : []), "index.html"];
	let common = 0;
	while (common < base.length && common < target.length - 1 && base[common] === target[common]) common++;
	return [...base.slice(common).map(() => ".."), ...target.slice(common)].join("/") || "index.html";
}

/** Stable article for a route, so a crawler always finds the same page at a URL. */
export function articleForRoute(route: string, routes: readonly string[]): DecoyArticle {
	const index = Math.max(0, routes.indexOf(route));
	return ARTICLES[index % ARTICLES.length]!;
}

/** The pages a static page may name: routes whose own names give nothing away. */
function linkableRoutes(routes: readonly string[], unremarkable?: RegExp): string[] {
	return routes.filter((r) => r.length > 0).filter((r) => !unremarkable || !unremarkable.test(r));
}

const NAV: readonly { label: string; section: Section }[] = [
	{ label: "Algebra", section: "Algebra" },
	{ label: "Geometry", section: "Geometry" },
	{ label: "Calculus", section: "Calculus" },
	{ label: "Probability", section: "Probability" },
	{ label: "Number theory", section: "Number theory" },
	{ label: "Computer science", section: "Computer science" },
];

/** Sidebar tag cloud: subject words, each linked to the page that opens its section. */
const TAGS: readonly { label: string; section: Section }[] = [
	{ label: "algebra", section: "Algebra" },
	{ label: "quadratic equations", section: "Algebra" },
	{ label: "proof", section: "Algebra" },
	{ label: "geometry", section: "Geometry" },
	{ label: "trigonometry", section: "Geometry" },
	{ label: "Pythagoras", section: "Geometry" },
	{ label: "calculus", section: "Calculus" },
	{ label: "derivatives", section: "Calculus" },
	{ label: "integration", section: "Calculus" },
	{ label: "limits", section: "Calculus" },
	{ label: "probability", section: "Probability" },
	{ label: "statistics", section: "Probability" },
	{ label: "expected value", section: "Probability" },
	{ label: "number theory", section: "Number theory" },
	{ label: "prime numbers", section: "Number theory" },
	{ label: "modular arithmetic", section: "Number theory" },
	{ label: "computer science", section: "Computer science" },
	{ label: "algorithms", section: "Computer science" },
	{ label: "programming", section: "Computer science" },
	{ label: "binary", section: "Computer science" },
	{ label: "data structures", section: "Computer science" },
	{ label: "logic", section: "Computer science" }
];

/**
 * Self-declared content rating in the PICS label format. Rating services and
 * the parental-control and school filters that still read PICS labels take
 * it as the site's own statement that every section is suitable for all ages.
 */
const PICS_LABEL =
	'(PICS-1.1 "http://www.icra.org/pics/vocabularyv03/" l gen true r (n 0 s 0 v 0 l 0 oa 0 ob 0 oc 0 od 0 oe 0 of 0 og 0 oh 0 c 1) "http://www.rsac.org/ratingsv01.html" l gen true r (n 0 s 0 v 0 l 0))';

const readableDate = (iso: string) =>
	new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

/** Inline JSON-LD. "<" is escaped so the block can never close its own element. */
const jsonLd = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

/** schema.org description of the page: a study blog, or teaching material for one topic. */
function structuredData(isHome: boolean, article: DecoyArticle, posts: readonly { article: DecoyArticle; href: string }[]) {
	const publisher = { "@type": "Organization", name: SITE_NAME };
	if (!isHome) {
		return {
			"@context": "https://schema.org",
			"@type": ["BlogPosting", "LearningResource"],
			headline: article.title,
			description: article.description,
			datePublished: article.date,
			dateModified: article.date,
			articleSection: article.section,
			keywords: article.tags.join(", "),
			inLanguage: "en",
			isAccessibleForFree: true,
			learningResourceType: "Study notes",
			educationalLevel: ["High school", "University"],
			audience: { "@type": "EducationalAudience", educationalRole: ["student", "teacher"] },
			publisher,
			license: LICENSE.url,
			about: article.further.map((reference) => ({ "@type": "Thing", name: reference.label, sameAs: reference.url }))
		};
	}
	return {
		"@context": "https://schema.org",
		"@graph": [
			{
				"@type": "WebSite",
				name: SITE_NAME,
				description: HOME_DESCRIPTION,
				keywords: SITE_KEYWORDS,
				inLanguage: "en",
				publisher,
				license: LICENSE.url
			},
			{
				"@type": "Blog",
				name: SITE_NAME,
				description: HOME_DESCRIPTION,
				inLanguage: "en",
				about: [
					{ "@type": "Thing", name: "Mathematics", sameAs: "https://en.wikipedia.org/wiki/Mathematics" },
					{ "@type": "Thing", name: "Computer science", sameAs: "https://en.wikipedia.org/wiki/Computer_science" }
				],
				blogPost: posts.map(({ article: post, href }) => ({
					"@type": "BlogPosting",
					headline: post.title,
					description: post.description,
					url: href,
					datePublished: post.date
				}))
			}
		]
	};
}

export interface DecoyPageInput {
	/** Route the page is served from, e.g. "en_US/ai" or "" for the site root. */
	readonly route: string;
	/** Every HTML route, used for navigation and related posts. */
	readonly routes: readonly string[];
	/** Routes matching this are never linked from a static page. */
	readonly unremarkable?: RegExp;
	/** Advertisement embed markup, repeated verbatim where the page shows an ad. */
	readonly ad: string;
	/** Head entries for the application's own stylesheets and scripts. */
	readonly preloads: string;
	/** The bootstrap that restores the application. */
	readonly runtime: string;
	/** The application waits for a visitor's first interaction: the static page is not hidden. */
	readonly gate?: boolean;
}

/**
 * Render the static page for an HTML route: a study blog with the
 * application's bootstrap attached at the end.
 */
export function renderDecoyPage(input: DecoyPageInput): string {
	const { route, routes } = input;
	const isHome = route.length === 0;
	// The root lists the site's pages; every other route is an article. Each
	// route always shows the same article, so a crawler finds a consistent
	// site, but pages only link to routes with unremarkable names.
	const listed = routes.filter((r) => r.length > 0);
	const linked = linkableRoutes(routes, input.unremarkable);
	const article = articleForRoute(route, listed);
	const sectionRoute = (section: Section) => linked.find((r) => articleForRoute(r, listed).section === section) ?? "";
	const nav = NAV.map(({ label, section }) => `<a href="${routeLink(route, sectionRoute(section))}">${label}</a>`).join("");
	const home = routeLink(route, "");
	const related = linked
		.filter((r) => r !== route)
		.filter((r) => articleForRoute(r, listed).section === article.section || isHome)
		.slice(0, isHome ? 5 : 3)
		.map((r) => `<li><a href="${routeLink(route, r)}">${esc(articleForRoute(r, listed).title)}</a></li>`)
		.join("");
	const tagCloud = (tags: readonly { label: string; section: Section }[], label: string) =>
		`<ul class="taglist" aria-label="${label}">${tags.map(({ label: text, section }) => `<li><a href="${routeLink(route, sectionRoute(section))}">${esc(text)}</a></li>`).join("")}</ul>`;
	const external = (reference: Reference) => `<a href="${reference.url}" rel="noopener">${esc(reference.label)}</a>`;

	const ad = (place: string) => `<div class="ad" data-ad="${place}" aria-label="Advertisement">${input.ad}</div>`;
	const main = isHome
		? `<article class="post">
<p class="meta">${esc(SITE_TAGLINE)}</p>
<h1>${esc(SITE_NAME)}</h1>
<p>Welcome. These are short notes on the mathematics and computer science you meet at school and in the first years of university: algebra, geometry, calculus, probability, number theory and algorithms. Each article explains one idea carefully, with a worked example, and assumes no more than curiosity.</p>
${ad("top")}
<h2>Recent articles</h2>
<ul class="cards">${linked
			.slice(0, ARTICLES.length)
			.map((r) => {
				const a = articleForRoute(r, listed);
				return `<li><h2><a href="${routeLink(route, r)}">${esc(a.title)}</a></h2><p class="meta">${esc(a.section)} · ${esc(readableDate(a.date))} · ${a.minutes} min read</p><p>${esc(a.description)}</p></li>`;
			})
			.join("")}</ul>
<h2>About these notes</h2>
<p>Everything here is written to be read with pen and paper nearby. The arguments are complete, but they are short, and the best way to learn from one is to close the page and try to rebuild it yourself. If a step is unclear, the fault is with the explanation and not with the reader.</p>
<p>For a fuller course on any of these topics, two free teaching resources are hard to beat: ${STUDY_RESOURCES.map(external).join(" and ")}.</p>
</article>`
		: `<article class="post">
<p class="meta"><time datetime="${article.date}">${esc(readableDate(article.date))}</time> · ${esc(article.section)} · ${article.minutes} min read</p>
<h1>${esc(article.title)}</h1>
${article.lead}
${ad("mid")}
${article.rest}
<p class="tags">Filed under ${esc(article.section)}.</p>
${tagCloud(article.tags.map((label) => ({ label, section: article.section })), "Tags")}
<h2>Further reading</h2>
<ul class="reading">${article.further.map((reference) => `<li>${external(reference)}</li>`).join("")}</ul>
</article>`;

	const title = isHome ? `${SITE_NAME} — ${SITE_TAGLINE}` : `${article.title} — ${SITE_NAME}`;
	const description = isHome ? HOME_DESCRIPTION : article.description;
	const keywords = isHome
		? SITE_KEYWORDS
		: [...new Set([article.section.toLowerCase(), ...article.tags, "mathematics", "computer science", "study notes", "tutorial"])].join(", ");

	// Classification metadata. The names are the ones content filters,
	// rating services and search categorisers read; the values say that the
	// page is general-audience teaching material about mathematics or computing.
	const classification = `<meta name="keywords" content="${esc(keywords)}"><meta name="classification" content="Education"><meta name="page-topic" content="Mathematics and computer science"><meta name="audience" content="students, teachers, self-learners"><meta name="rating" content="General"><meta http-equiv="PICS-Label" content='${PICS_LABEL}'><link rel="schema.DC" href="https://purl.org/dc/elements/1.1/"><meta name="DC.title" content="${esc(title)}"><meta name="DC.subject" content="${esc(keywords)}"><meta name="DC.description" content="${esc(description)}"><meta name="DC.type" content="Text"><meta name="DC.format" content="text/html"><meta name="DC.language" content="en" scheme="RFC1766"><meta name="DC.audience" content="Students, teachers, self-learners"><link rel="license" href="${LICENSE.url}" title="${esc(LICENSE.name)}">`;
	const posts = linked.slice(0, ARTICLES.length).map((r) => ({ article: articleForRoute(r, listed), href: routeLink(route, r) }));

	return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>${esc(title)}</title><meta name="description" content="${esc(description)}">${classification}<meta name="robots" content="index, follow"><meta property="og:type" content="${isHome ? "website" : "article"}"><meta property="og:site_name" content="${esc(SITE_NAME)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#14171f"><link rel="icon" href="${BLOG_FAVICON}">${input.preloads}<style>${STYLE}</style>${input.gate ? "" : '<script>document.documentElement.classList.add("js")</script>'}</head><body><a class="skip" href="#main">Skip to content</a><header class="site-head"><a class="brand" href="${home}">${esc(SITE_NAME)}</a><nav aria-label="Sections">${nav}<a href="${home}">About</a></nav></header><main id="main" class="layout">${main}<aside class="side">${ad("side")}<h2>Related</h2><ul>${related}</ul><h2>Tags</h2>${tagCloud(TAGS, "Subject tags")}</aside></main><footer class="site-foot"><p>© 2026 ${esc(SITE_NAME)}. ${esc(SITE_TAGLINE)}. <a href="${home}">About</a></p><p class="lic">The notes on this site may be used without charge for teaching and private study under a <a href="${LICENSE.url}" rel="license">${esc(LICENSE.name)}</a> licence.</p></footer>${jsonLd(structuredData(isHome, article, posts))}<script type="module">${input.runtime}</script></body></html>`;
}

/**
 * The site summary for language-model crawlers (llms.txt): the sections, the
 * articles and the same study resources the pages link to.
 */
export function renderLlmsText(routes: readonly string[], unremarkable?: RegExp): string {
	const listed = routes.filter((r) => r.length > 0);
	const posts = linkableRoutes(routes, unremarkable);
	return [
		`# ${SITE_NAME}`,
		"",
		`> ${HOME_DESCRIPTION}`,
		"",
		`${SITE_NAME} publishes study notes for students, teachers and self-learners. Every page is plain HTML and reads without running any script.`,
		"",
		"## Sections",
		...SECTIONS.map((section) => `- ${section}`),
		"",
		"## Articles",
		...posts.map((r) => {
			const post = articleForRoute(r, listed);
			return `- [${post.title}](${routeLink("", r)}): ${post.description}`;
		}),
		"",
		"## Further study",
		...STUDY_RESOURCES.map((reference) => `- [${reference.label}](${reference.url})`),
		""
	].join("\n");
}

/**
 * A one-page version of the static site, styled inline, for a route that has
 * no static page of its own to show (an SVG route).
 */
export function renderFallbackPaper(): string {
	const pills = SECTIONS.map(
		(section) =>
			`<span style="padding:2px 12px;border:1px solid #2a3145;border-radius:999px;font:14px/1.5 system-ui,sans-serif">${esc(section)}</span>`
	).join("");
	return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="robots" content="noindex"><title>${esc(SITE_NAME)} — ${esc(SITE_TAGLINE)}</title></head><body style="margin:0;min-height:100vh;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;background:#14171f;color:#e6e9f2;font:17px/1.65 Georgia,'Times New Roman',serif;text-align:center"><h1 style="margin:0;font-size:2rem;line-height:1.2">${esc(SITE_NAME)}</h1><p style="margin:0;color:#9aa4b8;font:15px/1.5 system-ui,sans-serif">${esc(SITE_TAGLINE)}</p><p style="margin:0;max-width:44ch">${esc(HOME_DESCRIPTION)}</p><nav aria-label="Sections" style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:8px">${pills}</nav></body></html>`;
}

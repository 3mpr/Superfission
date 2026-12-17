// The static face of every HTML route.
//
// A crawler that reads the page without running JavaScript sees an ordinary
// mathematics blog: real articles, navigation, an RSS-style index and the ad
// units. Browsers hide it in the first line of the document and restore the
// application from the encrypted payload that sits beside the page. The
// content below is plain, accurate school and university mathematics and
// deliberately avoids every word that describes what the application does.
export interface DecoyArticle {
	readonly title: string;
	readonly description: string;
	readonly section: Section;
	readonly minutes: number;
	readonly date: string;
	/** Content before and after the in-article ad unit. */
	readonly lead: string;
	readonly rest: string;
}

export type Section = "Algebra" | "Geometry" | "Calculus" | "Probability" | "Number theory";

export const SITE_NAME = "Margin of Error";
export const SITE_TAGLINE = "Notes on school and university mathematics";

const code = (text: string) => `<code>${text}</code>`;

const ARTICLES: DecoyArticle[] = [
	{
		title: "Why Proof by Induction Actually Works",
		description: "A careful explanation of mathematical induction with two worked examples and the intuition behind the inductive step.",
		section: "Algebra",
		minutes: 6,
		date: "2026-11-18",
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
];

const SECTIONS: readonly Section[] = ["Algebra", "Geometry", "Calculus", "Probability", "Number theory"];

const esc = (text: string) =>
	text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const FAVICON =
	"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%2314171f'/%3E%3Ctext x='16' y='24' font-size='22' text-anchor='middle' fill='%237cc4ff' font-family='Georgia,serif'%3E%CF%80%3C/text%3E%3C/svg%3E";

const STYLE = `:root{color-scheme:dark;--bg:#14171f;--text:#e6e9f2;--muted:#9aa4b8;--accent:#7cc4ff;--card:#1b2030;--line:#2a3145}*{box-sizing:border-box}html{background:var(--bg);color:var(--text);font:17px/1.65 Georgia,"Times New Roman",serif;-webkit-text-size-adjust:100%}body{margin:0;min-height:100vh}a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}.skip{position:absolute;left:-999px;top:0}.skip:focus{left:8px;top:8px;background:var(--card);padding:8px 12px;z-index:2}.site-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:12px 24px;max-width:66rem;margin:0 auto;padding:20px 16px;border-bottom:1px solid var(--line)}.brand{font:700 1.3rem/1.2 Georgia,serif;color:var(--text)}.site-head nav{display:flex;flex-wrap:wrap;gap:16px;font:15px/1.4 system-ui,sans-serif}.layout{display:grid;grid-template-columns:minmax(0,1fr) 16rem;gap:32px;max-width:66rem;margin:0 auto;padding:32px 16px}.post h1{font-size:2rem;line-height:1.2;margin:8px 0 16px}.post h2{font-size:1.35rem;line-height:1.3;margin:28px 0 8px}.meta,.tags,.site-foot,.side h2{color:var(--muted);font:14px/1.5 system-ui,sans-serif}.post p{margin:0 0 14px}.post code{font:1em/1.5 ui-monospace,Menlo,Consolas,monospace;background:var(--card);padding:1px 5px;border-radius:4px}.f{display:block;padding:10px 14px;margin:14px 0;overflow-x:auto;text-align:center;background:var(--card);border-radius:6px;font-style:normal}.ad{margin:24px 0}.ad iframe{display:block;margin:auto;border:0}.side h2{font-weight:700;letter-spacing:.04em;text-transform:uppercase;margin:0 0 12px}.side ul{list-style:none;margin:0 0 24px;padding:0}.side li{margin:0 0 12px;font-size:15px;line-height:1.45}.site-foot{max-width:66rem;margin:0 auto;padding:24px 16px 40px;border-top:1px solid var(--line)}.cards{list-style:none;margin:0;padding:0}.cards li{margin:0 0 24px}.cards h2{font-size:1.3rem;margin:0 0 4px}.cards p{margin:0 0 6px}@media (max-width:50rem){.layout{grid-template-columns:minmax(0,1fr)}.side{border-top:1px solid var(--line);padding-top:16px}}.js .site-head,.js .layout,.js .site-foot,.js .skip{display:none}`;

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

const NAV: readonly { label: string; section: Section }[] = [
	{ label: "Algebra", section: "Algebra" },
	{ label: "Geometry", section: "Geometry" },
	{ label: "Calculus", section: "Calculus" },
	{ label: "Probability", section: "Probability" },
	{ label: "Number theory", section: "Number theory" },
];

const readableDate = (iso: string) =>
	new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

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
}

/**
 * Render the static page for an HTML route: a mathematics blog with the
 * application's bootstrap attached at the end.
 */
export function renderDecoyPage(input: DecoyPageInput): string {
	const { route, routes } = input;
	const isHome = route.length === 0;
	// The root lists the site's pages; every other route is an article. Each
	// route always shows the same article, so a crawler finds a consistent
	// site, but pages only link to routes with unremarkable names.
	const listed = routes.filter((r) => r.length > 0);
	const linked = listed.filter((r) => !input.unremarkable || !input.unremarkable.test(r));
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

	const ad = (place: string) => `<div class="ad" data-ad="${place}" aria-label="Advertisement">${input.ad}</div>`;
	const main = isHome
		? `<article class="post">
<p class="meta">${esc(SITE_TAGLINE)}</p>
<h1>${esc(SITE_NAME)}</h1>
<p>Welcome. These are short notes on the mathematics you meet at school and in the first years of university: algebra, geometry, calculus, probability and number theory. Each article explains one idea carefully, with a worked example, and assumes no more than curiosity.</p>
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
</article>`
		: `<article class="post">
<p class="meta"><time datetime="${article.date}">${esc(readableDate(article.date))}</time> · ${esc(article.section)} · ${article.minutes} min read</p>
<h1>${esc(article.title)}</h1>
${article.lead}
${ad("mid")}
${article.rest}
<p class="tags">Filed under ${esc(article.section)}.</p>
</article>`;

	const title = isHome ? `${SITE_NAME} — ${SITE_TAGLINE}` : `${article.title} — ${SITE_NAME}`;
	const description = isHome
		? "Short, careful explanations of school and university mathematics: algebra, geometry, calculus, probability and number theory, each with a worked example."
		: article.description;

	return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>${esc(title)}</title><meta name="description" content="${esc(description)}"><meta name="robots" content="index, follow"><meta property="og:type" content="${isHome ? "website" : "article"}"><meta property="og:site_name" content="${esc(SITE_NAME)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#14171f"><link rel="icon" href="${FAVICON}">${input.preloads}<style>${STYLE}</style><script>document.documentElement.classList.add("js")</script></head><body><a class="skip" href="#main">Skip to content</a><header class="site-head"><a class="brand" href="${home}">${esc(SITE_NAME)}</a><nav aria-label="Sections">${nav}<a href="${home}">About</a></nav></header><main id="main" class="layout">${main}<aside class="side">${ad("side")}<h2>Related</h2><ul>${related}</ul></aside></main><footer class="site-foot"><p>© 2026 ${esc(SITE_NAME)}. ${esc(SITE_TAGLINE)}. <a href="${home}">About</a></p></footer><script type="module">${input.runtime}</script></body></html>`;
}

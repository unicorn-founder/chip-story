// src/components/auth/qr.ts
//
// A small QR code encoder, so /welcome can show "scan to get the iPhone app"
// without a dependency. Byte mode, error correction level M, versions 1–9 (up
// to 180 bytes — plenty for a URL), best of the eight masks by the standard
// penalty rules. It follows the structure of Project Nayuki's reference
// implementation (MIT), trimmed to what we use.

const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5];
const ECL_M_BITS = 0;

/** Returns the module grid, true = dark; size × size with no quiet zone. */
export function qrMatrix(text: string): boolean[][] {
    const bytes = Array.from(new TextEncoder().encode(text));
    let version = 1;
    while (version <= 9 && dataCodewords(version) < bytes.length + 2) version++;
    if (version > 9) throw new Error('Text too long for this QR encoder');

    // Mode 0100 (byte), 8-bit length, the bytes, terminator, padding.
    const bits: number[] = [];
    const push = (value: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
    push(0b0100, 4);
    push(bytes.length, 8);
    for (const b of bytes) push(b, 8);
    const capacity = dataCodewords(version) * 8;
    push(0, Math.min(4, capacity - bits.length));
    push(0, (8 - (bits.length % 8)) % 8);
    for (let pad = 0xEC; bits.length < capacity; pad ^= 0xEC ^ 0x11) push(pad, 8);
    const data: number[] = [];
    for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));

    const qr = new Grid(version);
    qr.drawFunctionPatterns();
    qr.drawCodewords(withEcc(data, version));
    let best = 0;
    let bestScore = Infinity;
    for (let mask = 0; mask < 8; mask++) {
        qr.applyMask(mask);
        qr.drawFormat(mask);
        const score = qr.penalty();
        if (score < bestScore) { best = mask; bestScore = score; }
        qr.applyMask(mask); // XOR again to undo
    }
    qr.applyMask(best);
    qr.drawFormat(best);
    return qr.modules;
}

function rawDataModules(ver: number): number {
    let result = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
        const align = Math.floor(ver / 7) + 2;
        result -= (25 * align - 10) * align - 55;
        if (ver >= 7) result -= 36;
    }
    return result;
}

const dataCodewords = (ver: number) => Math.floor(rawDataModules(ver) / 8) - ECC_PER_BLOCK[ver] * BLOCKS[ver];

// ---- Reed–Solomon over GF(256), polynomial 0x11D ------------------------------------

function gfMul(x: number, y: number): number {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
        z = (z << 1) ^ ((z >>> 7) * 0x11D);
        z ^= ((y >>> i) & 1) * x;
    }
    return z;
}

function divisor(degree: number): number[] {
    const result = new Array<number>(degree).fill(0);
    result[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
        for (let j = 0; j < result.length; j++) {
            result[j] = gfMul(result[j], root);
            if (j + 1 < result.length) result[j] ^= result[j + 1];
        }
        root = gfMul(root, 0x02);
    }
    return result;
}

function remainder(data: number[], div: number[]): number[] {
    const result = new Array<number>(div.length).fill(0);
    for (const b of data) {
        const factor = b ^ (result.shift() as number);
        result.push(0);
        div.forEach((coef, i) => { result[i] ^= gfMul(coef, factor); });
    }
    return result;
}

/** Splits into blocks, appends each block's ECC, and interleaves. */
function withEcc(data: number[], ver: number): number[] {
    const numBlocks = BLOCKS[ver];
    const eccLen = ECC_PER_BLOCK[ver];
    const raw = Math.floor(rawDataModules(ver) / 8);
    const numShort = numBlocks - (raw % numBlocks);
    const shortLen = Math.floor(raw / numBlocks);
    const div = divisor(eccLen);
    const blocks: number[][] = [];
    for (let i = 0, k = 0; i < numBlocks; i++) {
        const dat = data.slice(k, k + shortLen - eccLen + (i < numShort ? 0 : 1));
        k += dat.length;
        const ecc = remainder(dat, div);
        if (i < numShort) dat.push(0);
        blocks.push(dat.concat(ecc));
    }
    const result: number[] = [];
    for (let i = 0; i < blocks[0].length; i++) {
        blocks.forEach((block, j) => {
            if (i !== shortLen - eccLen || j >= numShort) result.push(block[i]);
        });
    }
    return result;
}

// ---- The grid -----------------------------------------------------------------------

class Grid {
    readonly version: number;
    readonly size: number;
    readonly modules: boolean[][];
    private readonly fixed: boolean[][];

    constructor(version: number) {
        this.version = version;
        this.size = version * 4 + 17;
        this.modules = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
        this.fixed = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
    }

    private set(x: number, y: number, dark: boolean) {
        this.modules[y][x] = dark;
        this.fixed[y][x] = true;
    }

    drawFunctionPatterns() {
        const n = this.size;
        for (let i = 0; i < n; i++) {
            this.set(6, i, i % 2 === 0);
            this.set(i, 6, i % 2 === 0);
        }
        for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
            for (let dy = -4; dy <= 4; dy++) {
                for (let dx = -4; dx <= 4; dx++) {
                    const x = cx + dx, y = cy + dy;
                    if (x < 0 || y < 0 || x >= n || y >= n) continue;
                    const d = Math.max(Math.abs(dx), Math.abs(dy));
                    this.set(x, y, d !== 2 && d !== 4);
                }
            }
        }
        const pos = this.alignmentPositions();
        const last = pos.length - 1;
        pos.forEach((cx, i) => pos.forEach((cy, j) => {
            if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) this.set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }));
        this.drawFormat(0); // reserves the format areas; redrawn once the mask is chosen
        if (this.version >= 7) {
            let rem = this.version;
            for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
            const bits = (this.version << 12) | rem;
            for (let i = 0; i < 18; i++) {
                const dark = ((bits >>> i) & 1) !== 0;
                const a = n - 11 + (i % 3), b = Math.floor(i / 3);
                this.set(a, b, dark);
                this.set(b, a, dark);
            }
        }
    }

    private alignmentPositions(): number[] {
        if (this.version === 1) return [];
        const count = Math.floor(this.version / 7) + 2;
        const step = Math.ceil((this.version * 4 + 4) / (count * 2 - 2)) * 2;
        const result = [6];
        for (let p = this.size - 7; result.length < count; p -= step) result.splice(1, 0, p);
        return result;
    }

    drawFormat(mask: number) {
        const data = (ECL_M_BITS << 3) | mask;
        let rem = data;
        for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
        const bits = ((data << 10) | rem) ^ 0x5412;
        const bit = (i: number) => ((bits >>> i) & 1) !== 0;
        const n = this.size;
        for (let i = 0; i <= 5; i++) this.set(8, i, bit(i));
        this.set(8, 7, bit(6));
        this.set(8, 8, bit(7));
        this.set(7, 8, bit(8));
        for (let i = 9; i < 15; i++) this.set(14 - i, 8, bit(i));
        for (let i = 0; i < 8; i++) this.set(n - 1 - i, 8, bit(i));
        for (let i = 8; i < 15; i++) this.set(8, n - 15 + i, bit(i));
        this.set(8, n - 8, true);
    }

    drawCodewords(data: number[]) {
        const n = this.size;
        let i = 0;
        for (let right = n - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5;
            for (let vert = 0; vert < n; vert++) {
                for (let j = 0; j < 2; j++) {
                    const x = right - j;
                    const upward = ((right + 1) & 2) === 0;
                    const y = upward ? n - 1 - vert : vert;
                    if (!this.fixed[y][x] && i < data.length * 8) {
                        this.modules[y][x] = ((data[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0;
                        i++;
                    }
                }
            }
        }
    }

    applyMask(mask: number) {
        const test = [
            (x: number, y: number) => (x + y) % 2 === 0,
            (_: number, y: number) => y % 2 === 0,
            (x: number) => x % 3 === 0,
            (x: number, y: number) => (x + y) % 3 === 0,
            (x: number, y: number) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
            (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0,
            (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
            (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
        ][mask];
        for (let y = 0; y < this.size; y++) {
            for (let x = 0; x < this.size; x++) {
                if (!this.fixed[y][x] && test(x, y)) this.modules[y][x] = !this.modules[y][x];
            }
        }
    }

    /** The standard's four penalty rules; lower scans better. */
    penalty(): number {
        const n = this.size;
        const m = this.modules;
        let score = 0;
        const lines: string[] = [];
        for (let y = 0; y < n; y++) lines.push(m[y].map((d) => (d ? '1' : '0')).join(''));
        for (let x = 0; x < n; x++) lines.push(m.map((row) => (row[x] ? '1' : '0')).join(''));
        for (const line of lines) {
            for (const run of line.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2;
            // Finder-like 1:1:3:1:1 with four light modules on a side, counting the quiet zone.
            const padded = `0000${line}0000`;
            for (const pattern of ['00001011101', '10111010000']) {
                for (let i = padded.indexOf(pattern); i !== -1; i = padded.indexOf(pattern, i + 1)) score += 40;
            }
        }
        let dark = 0;
        for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++) {
                if (m[y][x]) dark++;
                if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
            }
        }
        const total = n * n;
        score += Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10;
        return score;
    }
}

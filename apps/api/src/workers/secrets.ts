import { Effect } from "effect";
import { Digest, type SecureRandom } from "effect/crypto";
import { Base64Url } from "effect/encoding";

// Worker secrets are 32 random bytes, so a salted SHA-256 is already
// infeasible to brute-force; a deliberately slow password hash would only add
// latency to every reconnect.
const SECRET_BYTES = 32;
const SALT_BYTES = 16;

/** Worker secret generation and verification. Secrets are stored hashed, as
 *  `salt$hash`, so verification needs no separate salt column. */
export const makeSecrets = (
	random: SecureRandom.SecureRandom["Service"],
	digests: Digest.Digest["Service"],
) => {
	const digest = (salt: Uint8Array, secret: string) => {
		const secretBytes = new TextEncoder().encode(secret);
		const combined = new Uint8Array(salt.length + secretBytes.length);
		combined.set(salt, 0);
		combined.set(secretBytes, salt.length);
		return digests
			.digest(Digest.sha256, combined)
			.pipe(Effect.map(Base64Url.encode));
	};

	return {
		generate: random.randomBytes(SECRET_BYTES).pipe(Effect.map(Base64Url.encode)),

		hash: Effect.fnUntraced(function* (secret: string) {
			const salt = yield* random.randomBytes(SALT_BYTES);
			return `${Base64Url.encode(salt)}$${yield* digest(salt, secret)}`;
		}),

		verify: Effect.fnUntraced(function* (secret: string, stored: string) {
			const [saltText, expected] = stored.split("$");
			if (saltText === undefined || expected === undefined) return false;
			const salt = Base64Url.decode(saltText);
			if (salt._tag === "Failure") return false;
			return timingSafeEqual(yield* digest(salt.success, secret), expected);
		}),
	};
};

/** A random v4 UUID, for row and job ids. */
export const newId = (random: SecureRandom.SecureRandom["Service"]) =>
	random.uuidV4();

function timingSafeEqual(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

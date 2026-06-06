async function hash(text, userSalt = "", length = 16) {
    const encoder = new TextEncoder();
    const salt = encoder.encode(userSalt);
    const iterations = 100000; // 迭代次数，增加破解成本

    const keyMaterial = await crypto.subtle.importKey(
        "raw",
        encoder.encode(text),
        { name: "PBKDF2" },
        false,
        ["deriveBits"]
    );

    const derivedKey = await crypto.subtle.deriveBits(
        {
            name: "PBKDF2",
            salt: salt,
            iterations: iterations,
            hash: "SHA-512"
        },
        keyMaterial,
        256 // 输出长度
    );

    const base64 = btoa(String.fromCharCode(...new Uint8Array(derivedKey)))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");

    return base64.substring(0, length);
}

function split(str, firstHalfLonger = true) {
    if (!str || str.length === 0) {
        return ["", ""];
    }

    const length = str.length;
    if (length % 2 === 0) {
        const middleIndex = length / 2;
        return [str.substring(0, middleIndex), str.substring(middleIndex)];
    } else {
        const middleIndex = Math.floor(length / 2);
        if (firstHalfLonger) {
            return [
                str.substring(0, middleIndex + 1),
                str.substring(middleIndex + 1)
            ];
        } else {
            return [str.substring(0, middleIndex), str.substring(middleIndex)];
        }
    }
}
function secure(length = 8) {
    const array = new Uint8Array(length);
    crypto.getRandomValues(array);
    return Array.from(array, byte => byte.toString(16).padStart(2, "0")).join(
        ""
    );
}

const DEFAULT_APP_NAMES = [];

const merge = (...arrays) => [...new Set(arrays.flat())];
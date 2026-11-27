(function () {
    async function request(url, options) {
        const config = Object.assign({
            credentials: "same-origin",
            headers: {}
        }, options || {});
        if (config.body && typeof config.body !== "string") {
            config.headers["Content-Type"] = "application/json";
            config.body = JSON.stringify(config.body);
        }
        const response = await fetch(url, config);
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
            const error = new Error(payload.error || `Request failed (${response.status}).`);
            error.status = response.status;
            throw error;
        }
        return payload;
    }

    window.AarohanAPI = {
        get: url => request(url),
        post: (url, body) => request(url, { method: "POST", body }),
        put: (url, body) => request(url, { method: "PUT", body }),
        delete: url => request(url, { method: "DELETE" }),
        notifyUpdated: () => {
            window.dispatchEvent(new CustomEvent("aarohan:data-updated"));
            try {
                localStorage.setItem("aarohanDataUpdated", `${Date.now()}-${Math.random()}`);
            } catch (error) {
                console.error("Could not notify other open Aarohan pages about the update.", error);
            }
        }
    };
})();


document.addEventListener("DOMContentLoaded", function () {

    const loginForm = document.getElementById("loginForm");
    const usernameInput = document.getElementById("username");
    const passwordInput = document.getElementById("password");
    const roleInput = document.getElementById("role");
    const loginMessage = document.getElementById("loginMessage");
    const loginButton = document.getElementById("loginButton");

    if (!loginForm) {
        console.error("Login form not found.");
        return;
    }

    loginForm.addEventListener("submit", async function (event) {
        event.preventDefault();

        loginMessage.textContent = "";

        const username = usernameInput.value.trim();
        const password = passwordInput.value;
        const role = roleInput.value;

        if (!username || !password || !role) {
            loginMessage.textContent = "Please fill in all fields.";
            return;
        }

        loginButton.disabled = true;
        loginButton.querySelector("span").textContent = "Signing in...";

        try {
            if (!window.AarohanAPI ||
                typeof window.AarohanAPI.post !== "function") {
                throw new Error("API connection is not configured. Check js/api.js.");
            }

            const result = await window.AarohanAPI.post(
                "/api/auth/login",
                {
                    username: username,
                    password: password,
                    role: role
                }
            );

            if (!result || !result.user) {
                throw new Error("Invalid server response.");
            }

            localStorage.setItem(
                "aarohanCurrentUser",
                JSON.stringify(result.user)
            );

            window.location.replace("dashboard.html");

        } catch (error) {

            loginMessage.textContent = error.message ||
                "Unable to sign in. Check your username, password and selected role.";

        } finally {

            loginButton.disabled = false;
            loginButton.querySelector("span").textContent = "Sign in to dashboard";

        }
    });

});

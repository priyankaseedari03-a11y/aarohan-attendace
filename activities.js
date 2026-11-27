document.addEventListener("DOMContentLoaded", function () {
    const tableBody = document.getElementById("activityTableBody");
    const searchInput = document.getElementById("activitySearch");
    const filterSelect = document.getElementById("activityFilter");
    let activities = [];

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        })[char]);
    }

    async function loadActivities() {
        activities = await AarohanAPI.get("/api/activities");
        renderActivities();
    }

    function renderActivities() {
        document.getElementById("totalActivities").textContent = activities.length;
        document.getElementById("studentActivities").textContent =
            activities.filter(activity => activity.type.startsWith("Student")).length;
        document.getElementById("attendanceActivities").textContent =
            activities.filter(activity => activity.type.startsWith("Attendance")).length;
        const query = searchInput.value.trim().toLowerCase();
        const type = filterSelect.value;
        const rows = activities.filter(activity =>
            (type === "All" || activity.type === type) &&
            [activity.type, activity.description, activity.username, activity.name, activity.role]
                .join(" ").toLowerCase().includes(query)
        );
        tableBody.innerHTML = rows.length ? rows.map(activity => `
            <tr><td class="activity-type">${escapeHTML(activity.type)}</td>
            <td>${escapeHTML(activity.description)}</td><td>${escapeHTML(activity.name || activity.username)}</td>
            <td>${escapeHTML(activity.role)}</td><td>${escapeHTML(new Date(activity.timestamp).toLocaleString())}</td></tr>
        `).join("") : '<tr><td colspan="5">No activities found.</td></tr>';
    }

    searchInput.addEventListener("input", renderActivities);
    filterSelect.addEventListener("change", renderActivities);
    document.getElementById("printActivities").addEventListener("click", () => window.print());
    window.addEventListener("aarohan:data-updated", () => loadActivities().catch(console.error));
    window.addEventListener("storage", event => {
        if (event.key === "aarohanDataUpdated") loadActivities().catch(console.error);
    });
    loadActivities().catch(error => {
        tableBody.innerHTML = `<tr><td colspan="5">${escapeHTML(error.message)}</td></tr>`;
    });
});

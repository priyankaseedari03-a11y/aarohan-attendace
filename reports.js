document.addEventListener("DOMContentLoaded", function () {
    const fromDate = document.getElementById("fromDate");
    const toDate = document.getElementById("toDate");
    const period = document.getElementById("reportPeriod");
    const dateBody = document.getElementById("dateReportBody");
    const studentBody = document.getElementById("studentReportBody");
    const lateBody = document.getElementById("lateReportBody");
    const message = document.getElementById("reportMessage");
    let reportData = { records: [], students: [] };

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        })[char]);
    }

    function localDate(date) {
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    }

    function applyPeriod() {
        const now = new Date();
        const end = localDate(now);
        if (period.value === "daily") {
            fromDate.value = end;
            toDate.value = end;
        } else if (period.value === "weekly") {
            const start = new Date(now);
            start.setDate(now.getDate() - ((now.getDay() + 6) % 7));
            fromDate.value = localDate(start);
            toDate.value = end;
        } else if (period.value === "monthly") {
            fromDate.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
            toDate.value = end;
        }
    }

    async function renderReport() {
        if (fromDate.value && toDate.value && fromDate.value > toDate.value) {
            message.textContent = "The start date must be on or before the end date.";
            return;
        }
        message.textContent = "";
        try {
            const query = new URLSearchParams();
            if (fromDate.value) query.set("from", fromDate.value);
            if (toDate.value) query.set("to", toDate.value);
            reportData = await AarohanAPI.get(`/api/reports?${query}`);
            renderData();
        } catch (error) {
            message.textContent = error.message || "Could not load the requested report.";
            dateBody.innerHTML = `<tr><td colspan="5">${escapeHTML(message.textContent)}</td></tr>`;
        }
    }

    function renderData() {
        const totals = { Present: 0, Absent: 0, Late: 0 };
        const byDate = new Map();
        const byStudent = new Map(reportData.students.map(student => [student.studentId, {
            studentId: student.studentId, studentName: student.studentName, Present: 0, Absent: 0, Late: 0
        }]));
        reportData.records.forEach(record => {
            if (!Object.prototype.hasOwnProperty.call(totals, record.status)) return;
            totals[record.status] += 1;
            if (!byDate.has(record.date)) byDate.set(record.date, { Present: 0, Absent: 0, Late: 0 });
            byDate.get(record.date)[record.status] += 1;
            if (!byStudent.has(record.studentId)) byStudent.set(record.studentId, {
                studentId: record.studentId, studentName: record.studentName, Present: 0, Absent: 0, Late: 0
            });
            byStudent.get(record.studentId)[record.status] += 1;
        });

        const marked = totals.Present + totals.Absent + totals.Late;
        const rate = marked ? Math.round(((totals.Present + totals.Late) / marked) * 100) : 0;
        document.getElementById("totalStudents").textContent = reportData.students.length;
        document.getElementById("totalPresent").textContent = totals.Present;
        document.getElementById("totalAbsent").textContent = totals.Absent;
        document.getElementById("totalLate").textContent = totals.Late;
        document.getElementById("presentPercentage").textContent = `${marked ? Math.round(totals.Present / marked * 100) : 0}% of marked records`;
        document.getElementById("absentPercentage").textContent = `${marked ? Math.round(totals.Absent / marked * 100) : 0}% of marked records`;
        document.getElementById("attendanceRate").textContent = `${rate}%`;
        document.getElementById("attendanceProgress").style.width = `${rate}%`;

        const dateEntries = [...byDate.entries()].sort((a, b) => b[0].localeCompare(a[0]));
        dateBody.innerHTML = dateEntries.length ? dateEntries.map(([date, counts]) => `
            <tr><td>${escapeHTML(date)}</td><td>${counts.Present}</td><td>${counts.Absent}</td>
            <td>${counts.Late}</td><td>${counts.Present + counts.Absent + counts.Late}</td></tr>
        `).join("") : '<tr><td colspan="5">No attendance records available for this date range.</td></tr>';

        const students = [...byStudent.values()].sort((a, b) => a.studentName.localeCompare(b.studentName));
        studentBody.innerHTML = students.length ? students.map(student => {
            const total = student.Present + student.Absent + student.Late;
            const presentPercentage = total ? Math.round(student.Present / total * 100) : 0;
            const absentPercentage = total ? Math.round(student.Absent / total * 100) : 0;
            return `<tr><td>${escapeHTML(student.studentId)}</td><td>${escapeHTML(student.studentName)}</td>
                <td>${student.Present}</td><td>${student.Absent}</td><td>${student.Late}</td>
                <td>${presentPercentage}%</td><td>${absentPercentage}%</td></tr>`;
        }).join("") : '<tr><td colspan="7">No student records available.</td></tr>';

        const lateRecords = reportData.records.filter(record => record.status === "Late");
        lateBody.innerHTML = lateRecords.length ? lateRecords.map(record => `
            <tr><td>${escapeHTML(record.date)}</td><td>${escapeHTML(record.studentId)}</td>
            <td>${escapeHTML(record.studentName)}</td><td>${escapeHTML(record.markedAt || "-")}</td></tr>
        `).join("") : '<tr><td colspan="4">No late arrivals in this date range.</td></tr>';
    }

    function csvCell(value) {
        return `"${String(value ?? "").replace(/"/g, '""')}"`;
    }

    document.getElementById("applyFilter").addEventListener("click", renderReport);
    period.addEventListener("change", () => {
        applyPeriod();
        renderReport();
    });
    document.getElementById("resetFilter").addEventListener("click", () => {
        fromDate.value = "";
        toDate.value = "";
        period.value = "custom";
        renderReport();
    });
    document.getElementById("exportCsv").addEventListener("click", () => {
        const rows = [["Date", "Student ID", "Student Name", "Status", "Source", "Marked At"]];
        reportData.records.forEach(record => rows.push([
            record.date, record.studentId, record.studentName, record.status, record.source, record.markedAt
        ]));
        const content = "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
        const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = `aarohan-attendance-${fromDate.value || "all"}-to-${toDate.value || "all"}.csv`;
        link.click();
        URL.revokeObjectURL(url);
    });
    document.getElementById("printReport").addEventListener("click", () => window.print());
    window.addEventListener("aarohan:data-updated", renderReport);
    window.addEventListener("storage", event => {
        if (event.key === "aarohanDataUpdated") renderReport();
    });
    renderReport();
});

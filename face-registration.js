document.addEventListener("DOMContentLoaded", async function () {
    const video = document.getElementById("cameraPreview");
    const placeholder = document.getElementById("cameraPlaceholder");
    const studentSelect = document.getElementById("studentSelect");
    const consentedByName = document.getElementById("consentedByName");
    const consentRecorded = document.getElementById("consentRecorded");
    const message = document.getElementById("faceMessage");
    const startButton = document.getElementById("startCamera");
    const captureButton = document.getElementById("captureFace");
    const stopButton = document.getElementById("stopCamera");
    const table = document.getElementById("enrollmentTable");
    let stream = null;
    let modelsReady = false;

    function showMessage(text, isError) {
        message.textContent = text;
        message.style.color = isError ? "#b42318" : "#2166a5";
    }

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        })[char]);
    }

    async function loadModels() {
        if (modelsReady) return;
        try {
            const manifests = [
                "tiny_face_detector_model-weights_manifest.json",
                "face_landmark_68_tiny_model-weights_manifest.json",
                "face_recognition_model-weights_manifest.json"
            ];
            const responses = await Promise.all(manifests.map(file => fetch(`/models/${file}`)));
            if (responses.some(response => !response.ok)) {
                throw new Error("Local model files are missing.");
            }
            await Promise.all([
                faceapi.nets.tinyFaceDetector.loadFromUri("/models"),
                faceapi.nets.faceLandmark68TinyNet.loadFromUri("/models"),
                faceapi.nets.faceRecognitionNet.loadFromUri("/models")
            ]);
            modelsReady = true;
        } catch (error) {
            throw new Error(`Could not load local face models. Run npm install, then npm start, and open http://localhost:3000/face-registration.html (not Live Server or file://). Details: ${error.message}`);
        }
    }

    async function loadStudents() {
        const students = await AarohanAPI.get("/api/students");
        const active = students.filter(student => student.status === "Active");
        studentSelect.innerHTML = '<option value="">Select a student</option>' +
            active.map(student => `<option value="${escapeHTML(student.studentId)}">${escapeHTML(student.studentName)} · ${escapeHTML(student.studentId)}${student.rollNumber ? ` · ${escapeHTML(student.rollNumber)}` : ""} · ${escapeHTML(student.studentClass)}</option>`).join("");
    }

    async function loadEnrollments() {
        const enrollments = await AarohanAPI.get("/api/face-enrollments");
        table.innerHTML = enrollments.length ? enrollments.map(enrollment => `
            <tr>
                <td>${escapeHTML(enrollment.studentId)}</td>
                <td>${escapeHTML(enrollment.studentName)}</td>
                <td>${escapeHTML(new Date(enrollment.enrolledAt).toLocaleString())}</td>
                <td><button type="button" class="danger-button" data-remove="${escapeHTML(enrollment.studentId)}">Remove</button></td>
            </tr>`).join("") : '<tr><td colspan="4">No enrolled students yet.</td></tr>';
    }

    async function startCamera() {
        try {
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                throw new Error("Webcam access requires http://localhost or HTTPS. Open this page from the Aarohan app, not file://.");
            }
            await loadModels();
            stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
                audio: false
            });
            video.srcObject = stream;
            await video.play();
            placeholder.classList.add("hidden");
            startButton.disabled = true;
            captureButton.disabled = false;
            stopButton.disabled = false;
            showMessage("Camera is ready. Center one face in the preview.", false);
        } catch (error) {
            showMessage(error.name === "NotAllowedError"
                ? "Camera permission was denied. Allow camera access in the browser/site settings, then retry."
                : error.name === "NotFoundError"
                    ? "No webcam was found. Connect a camera and retry."
                    : error.message || "Unable to start the camera.", true);
        }
    }

    function stopCamera() {
        if (stream) stream.getTracks().forEach(track => track.stop());
        stream = null;
        video.srcObject = null;
        placeholder.classList.remove("hidden");
        startButton.disabled = false;
        captureButton.disabled = true;
        stopButton.disabled = true;
    }

    startButton.addEventListener("click", startCamera);
    stopButton.addEventListener("click", stopCamera);
    captureButton.addEventListener("click", async function () {
        if (!studentSelect.value) return showMessage("Select a student before capturing.", true);
        if (!consentedByName.value.trim() || !consentRecorded.checked) {
            return showMessage("Record the consenting person's name and confirm consent before enrollment.", true);
        }
        captureButton.disabled = true;
        try {
            const result = await faceapi.detectAllFaces(
                video,
                new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.55 })
            ).withFaceLandmarks(true).withFaceDescriptors();
            if (result.length !== 1) {
                throw new Error(result.length ? "More than one face detected. Ensure only the student is in frame." : "No face detected. Improve lighting and face the camera.");
            }
            await AarohanAPI.post("/api/face-enrollments", {
                studentId: studentSelect.value,
                descriptor: Array.from(result[0].descriptor),
                consentRecorded: true,
                consentedByName: consentedByName.value.trim()
            });
            AarohanAPI.notifyUpdated();
            showMessage("Face enrollment saved securely. No camera image was uploaded.", false);
            studentSelect.value = "";
            consentedByName.value = "";
            consentRecorded.checked = false;
            await loadEnrollments();
        } catch (error) {
            showMessage(error.message || "Face enrollment failed.", true);
        } finally {
            captureButton.disabled = !stream;
        }
    });

    table.addEventListener("click", async event => {
        const button = event.target.closest("[data-remove]");
        if (!button || !window.confirm(`Remove face enrollment for ${button.dataset.remove}?`)) return;
        button.disabled = true;
        try {
            await AarohanAPI.delete(`/api/face-enrollments/${encodeURIComponent(button.dataset.remove)}`);
            AarohanAPI.notifyUpdated();
            showMessage("Face enrollment removed.", false);
            await loadEnrollments();
        } catch (error) {
            button.disabled = false;
            showMessage(error.message, true);
        }
    });

    window.addEventListener("pagehide", stopCamera);
    try {
        await Promise.all([loadStudents(), loadEnrollments()]);
    } catch (error) {
        studentSelect.innerHTML = '<option value="">Could not load students</option>';
        showMessage(`Enrollment data unavailable: ${error.message}. Start the Node app and confirm MySQL is running.`, true);
    }
});

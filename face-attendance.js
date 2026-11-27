document.addEventListener("DOMContentLoaded", async function () {
    const video = document.getElementById("cameraPreview");
    const placeholder = document.getElementById("cameraPlaceholder");
    const startButton = document.getElementById("startCamera");
    const stopButton = document.getElementById("stopCamera");
    const recognitionMessage = document.getElementById("recognitionMessage");
    const matchName = document.getElementById("matchName");
    const matchDetails = document.getElementById("matchDetails");
    const attendanceResult = document.getElementById("attendanceResult");
    const manualStudent = document.getElementById("manualStudent");
    const manualMessage = document.getElementById("manualMessage");
    let stream = null;
    let modelsReady = false;
    let matching = false;
    let loopTimer = null;

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        })[char]);
    }

    async function loadModels() {
        if (modelsReady) return;
        recognitionMessage.textContent = "Loading face recognition models…";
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
            throw new Error(`Could not load local face models. Run npm install, then npm start, and open http://localhost:3000/face-attendance.html (not Live Server or file://). Details: ${error.message}`);
        }
    }

    async function loadStudents() {
        const students = await AarohanAPI.get("/api/students");
        const active = students.filter(student => student.status === "Active");
        manualStudent.innerHTML = '<option value="">Select a student</option>' +
            active.map(student => `<option value="${escapeHTML(student.studentId)}">${escapeHTML(student.studentName)} · ${escapeHTML(student.studentId)}${student.rollNumber ? ` · ${escapeHTML(student.rollNumber)}` : ""} · ${escapeHTML(student.studentClass)}</option>`).join("");
    }

    function localDate() {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    }

    async function recognizeFrame() {
        if (!stream || matching || video.readyState < 2) return;
        matching = true;
        try {
            const faces = await faceapi.detectAllFaces(
                video,
                new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.6 })
            ).withFaceLandmarks(true).withFaceDescriptors();
            if (faces.length === 0) {
                recognitionMessage.textContent = "No face detected. Face the camera in good lighting.";
                matchName.textContent = "Unknown Student";
                matchDetails.textContent = "No face was detected.";
                attendanceResult.textContent = "";
                return;
            }
            if (faces.length !== 1) {
                recognitionMessage.textContent = "More than one face detected. Attendance was not marked.";
                matchName.textContent = "Unknown Student — manual verification required";
                matchDetails.textContent = "Keep one student in the camera frame.";
                attendanceResult.textContent = "";
                return;
            }
            const result = await AarohanAPI.post("/api/face/recognize", {
                descriptor: Array.from(faces[0].descriptor),
                date: localDate()
            });
            if (!result.matched) {
                recognitionMessage.textContent = result.reason === "no_enrollments"
                    ? "No face enrollments are available."
                    : "Unknown Student — no reliable match. Attendance was not marked.";
                matchName.textContent = "Unknown Student";
                matchDetails.textContent = result.reason === "ambiguous"
                    ? "The best match was too close to another enrolled identity."
                    : result.reason === "no_enrollments"
                        ? "Ask an administrator to enroll students with consent."
                        : "Try again or use manual verification.";
                attendanceResult.textContent = "";
                return;
            }
            matchName.textContent = result.student.studentName;
            matchDetails.textContent = `Student ID: ${result.student.studentId} · Roll: ${result.student.rollNumber || "Not recorded"} · Class: ${result.student.studentClass}`;
            attendanceResult.textContent = result.attendance.firstMark
                ? "Present marked successfully for today."
                : `Already recorded today as ${result.attendance.record.status} (${result.attendance.record.source}).`;
            if (result.attendance.firstMark) AarohanAPI.notifyUpdated();
            recognitionMessage.textContent = "Identity matched.";
        } catch (error) {
            recognitionMessage.textContent = error.message || "Recognition request failed.";
        } finally {
            matching = false;
            if (stream) loopTimer = window.setTimeout(recognizeFrame, 1200);
        }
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
            stopButton.disabled = false;
            recognitionMessage.textContent = "Camera is ready. Looking for one face…";
            recognizeFrame();
        } catch (error) {
            recognitionMessage.textContent = error.name === "NotAllowedError"
                ? "Camera permission was denied. Allow camera access in the browser/site settings, then retry."
                : error.name === "NotFoundError"
                    ? "No webcam was found. Connect a camera and retry."
                    : error.message || "Unable to start the camera.";
        }
    }

    function stopCamera() {
        window.clearTimeout(loopTimer);
        if (stream) stream.getTracks().forEach(track => track.stop());
        stream = null;
        video.srcObject = null;
        placeholder.classList.remove("hidden");
        startButton.disabled = false;
        stopButton.disabled = true;
        recognitionMessage.textContent = "Camera stopped.";
    }

    startButton.addEventListener("click", startCamera);
    stopButton.addEventListener("click", stopCamera);
    document.getElementById("manualVerify").addEventListener("click", async function () {
        if (!manualStudent.value) {
            manualMessage.textContent = "Select the student you have manually verified.";
            return;
        }
        const button = this;
        button.disabled = true;
        try {
            const result = await AarohanAPI.post("/api/attendance/manual", {
                studentId: manualStudent.value,
                date: localDate()
            });
            AarohanAPI.notifyUpdated();
            manualMessage.textContent = result.alreadyPresent
                ? `${result.studentName} was already marked Present today.`
                : `${result.studentName} was manually verified and marked Present.`;
            if (result.alreadyPresent) manualMessage.textContent = `${result.studentName} was already recorded as Present today.`;
        } catch (error) {
            manualMessage.textContent = error.message || "Manual attendance could not be saved.";
        } finally {
            button.disabled = false;
        }
    });
    window.addEventListener("pagehide", stopCamera);

    try {
        await loadStudents();
    } catch (error) {
        manualStudent.innerHTML = '<option value="">Could not load students</option>';
        manualMessage.textContent = `Student list unavailable: ${error.message}. Start the Node app and confirm MySQL is running.`;
    }
});

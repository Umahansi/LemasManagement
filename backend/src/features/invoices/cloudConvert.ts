const CLOUDCONVERT_API_BASE = "https://api.cloudconvert.com/v2";

type CloudConvertTask = {
    id: string;
    name: string;
    operation: string;
    status: string;
    message?: string;
    result?: {
        form?: { url: string; parameters: Record<string, string> };
        files?: { url: string; filename: string }[];
    };
};

type CloudConvertJob = {
    id: string;
    status: string;
    tasks: CloudConvertTask[];
};

function requireApiKey(): string {
    const key = process.env.CLOUDCONVERT_API_KEY;
    if (!key) {
        throw new Error("CLOUDCONVERT_API_KEY is not configured");
    }
    return key;
}

async function cloudConvertRequest<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(`${CLOUDCONVERT_API_BASE}${path}`, {
        ...init,
        headers: {
            Authorization: `Bearer ${requireApiKey()}`,
            ...(init?.headers ?? {}),
        },
    });
    if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(`CloudConvert request to ${path} failed (${response.status}): ${body}`);
    }
    const json = (await response.json()) as { data: T };
    return json.data;
}

/**
 * Converts a PDF (the same branded invoice bytes the PDF download uses) into
 * a real, editable .docx via CloudConvert - a genuine PDF->Word conversion,
 * not a re-layout, so it keeps whatever the admin's uploaded template looks
 * like (logo, terms & conditions, styling). Requires CLOUDCONVERT_API_KEY.
 */
export async function convertPdfToDocx(pdfBytes: Uint8Array, fileName: string): Promise<Buffer> {
    const job = await cloudConvertRequest<CloudConvertJob>("/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            tasks: {
                "import-file": { operation: "import/upload" },
                "convert-file": {
                    operation: "convert",
                    input: "import-file",
                    input_format: "pdf",
                    output_format: "docx",
                },
                "export-file": { operation: "export/url", input: "convert-file" },
            },
        }),
    });

    const importTask = job.tasks.find((t) => t.name === "import-file");
    const uploadForm = importTask?.result?.form;
    if (!uploadForm) {
        throw new Error("CloudConvert did not return an upload target for the import task");
    }

    const form = new FormData();
    for (const [key, value] of Object.entries(uploadForm.parameters)) {
        form.append(key, value);
    }
    form.append("file", new Blob([Buffer.from(pdfBytes)], { type: "application/pdf" }), fileName);

    const uploadResponse = await fetch(uploadForm.url, { method: "POST", body: form });
    if (!uploadResponse.ok) {
        const body = await uploadResponse.text().catch(() => "");
        throw new Error(`CloudConvert file upload failed (${uploadResponse.status}): ${body}`);
    }

    const finishedJob = await cloudConvertRequest<CloudConvertJob>(`/jobs/${job.id}/wait`);
    if (finishedJob.status !== "finished") {
        const failedTask = finishedJob.tasks.find((t) => t.status === "error");
        throw new Error(failedTask?.message ?? "CloudConvert job did not finish successfully");
    }

    const exportTask = finishedJob.tasks.find((t) => t.name === "export-file");
    const resultFile = exportTask?.result?.files?.[0];
    if (!resultFile) {
        throw new Error("CloudConvert did not return a converted file");
    }

    const fileResponse = await fetch(resultFile.url);
    if (!fileResponse.ok) {
        throw new Error(`Downloading the converted file failed (${fileResponse.status})`);
    }
    return Buffer.from(await fileResponse.arrayBuffer());
}

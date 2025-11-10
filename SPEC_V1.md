AGENTS: PLEASE DO NOT UPDATE THIS FILE UNLESS OTHERWISE BLOCKED. IF IT MUST CHANGE, COPY IT TO SPEC_V[N+1] FIRST.

## 1. Project Overview

**Project Name:** POSIX.land

**Mission:** A web-based community for creating, sharing, and executing small web applications and TUI (Text-based User Interface) tools. All development and execution of user-generated code occurs client-side in a sandboxed WebAssembly (Wasm) POSIX environment.

**Core Principle:** The server is a "dumb" host for authentication and static file storage. It **never** executes user code. The client's browser does all the work, creating a secure, isolated "walled garden" for retro-style development.

---

## 2. Core Architecture

The system is split into two distinct parts: the **Server Host** and the **Client "Hackbox."**

### 2.1 Server Host (The "Community")
* **Role:** Manages user accounts, stores project files, and serves the client application.
* **Technology:** A standard web server and API (e.g., Node.js, Go) with a database (e.g., PostgreSQL).
* **Security:** The server's only job is to `POST` (on deploy) and `GET` (on load) user project files, which it treats as opaque binary blobs (e.g., `project.zip`). It has zero knowledge of their contents.

### 2.2 Client "Hackbox" (The "Walled Garden")
* **Role:** This is the entire developer and visitor environment. It is a single-page application (SPA) that loads in the user's browser.
* **Technology:** It consists of a Wasm-compiled POSIX environment, an in-browser filesystem, and a JavaScript-based terminal UI.
* **Execution:** All `sh`, `vi`, `grep`, `awk`, and web server processes are Wasm modules running in a web worker, completely isolated from the user's host OS and the server.

---

## 3. Component Deep-Dive: The "Hackbox"

This is the main application served to all users.

### 3.1 The Terminal Interface
* **Component:** The primary UI for the Hackbox.
* **OTS Framework:** **`xterm.js`**.
* **Function:** Provides a full-featured terminal emulator in the browser. Its `stdin` is connected to user keyboard input, and its `stdout` is connected to the `stdout` of the Wasm-based shell.

### 3.2 The Wasm POSIX Environment
* **Component:** A WebAssembly module compiled with **Emscripten** and **WASI** (WebAssembly System Interface) support.
* **OTS Frameworks:**
    * **Toolchain:** **Emscripten** (for C/C++ projects).
    * **Core Utilities:** A static-linked build of **`busybox`**. This provides `sh` (as `ash`), `vi`, `grep`, `sed`, `awk`, `cat`, `ls`, `mv`, etc., in a single small binary.
    * **Custom Tools:** Our `gw` (Gateway) tool will be written in a Wasm-friendly language (like Rust or C) and compiled to Wasm, then included in the environment.

### 3.3 The In-Browser Filesystem
* **Component:** Provides the `~` directory and `/` root for the Wasm environment.
* **OTS Framework:** Emscripten's filesystem layer.
    * **`MEMFS`:** A volatile, in-memory filesystem. This is the default. When the "Hackbox" boots, the user's project files are fetched from the server and unzipped into `MEMFS`.
    * **`IDBFS`:** A persistent filesystem layered on top of the browser's **IndexedDB**. This can be used to give the user local persistence for their work *before* they "deploy" (upload) it.

### 3.4 The In-Browser Server (The Core Trick)
* **Goal:** Allow a user's CGI script (running in Wasm) to be "served" to an `iframe` in the same browser tab.
* **Components:**
    1.  **Wasm HTTP Server:** A tiny, static-linked server (e.g., `darkhttpd`) compiled to Wasm.
    2.  **Network Interception:** A **Service Worker**.
* **Execution Flow:**
    1.  User starts `darkhttpd.wasm --cgi /cgi-bin/` inside their Wasm shell.
    2.  The `darkhttpd` Wasm module *thinks* it's binding to `127.0.0.1:8080`.
    3.  WASI socket calls are intercepted by a JavaScript "shim" (provided by Emscripten/WASI).
    4.  A **Service Worker** (registered by the Hackbox SPA) is configured to intercept all `fetch` requests originating from its scope (e.g., for `posix.land/~user/preview/*`).
    5.  When the user opens the "preview" `iframe`, the iframe tries to fetch `posix.land/~user/preview/cgi-bin/mytool`.
    6.  The Service Worker intercepts this request. Instead of going to the network, it forwards the request data (path, query string) to the running `darkhttpd.wasm` module.
    7.  The `darkhttpd.wasm` module runs the CGI script (`/cgi-bin/mytool`), which is our `gw --cgi` tool.
    8.  The `stdout` (HTML) from the script is captured and passed *back* to the Service Worker, which uses it to construct a `Response` object to fulfill the `iframe`'s original `fetch` request.

---

## 4. Component Deep-Dive: The Server Host

* **Framework:** Any standard API backend (e.g., Node.js with **Fastify** or **Express**, Go with **Gin**).
* **Database:** **PostgreSQL** for user data (username, hashed password).
* **Storage:** Any S3-compatible object storage (or the server's local filesystem for V1) to store the user's `project.zip` files.
* **API Endpoints:**
    * `POST /api/auth/register` (Creates user)
    * `POST /api/auth/login` (Returns JWT)
    * `GET /api/project/:username` (Returns the latest `project.zip` for that user)
    * `POST /api/project/deploy` (Requires auth. Accepts a new `project.zip` upload)
    * `GET /hackbox.js` (Serves the main SPA)
    * `GET /wasm/posix.wasm` (Serves the Wasm environment)

---

## 5. Development Roadmap

### Milestone 1: The Core Hackbox (Proof of Concept)
* **Goal:** Create a single HTML page that loads `xterm.js`.
* **Tasks:**
    1.  Compile a minimal `busybox` (with `sh` and `vi`) to Wasm using Emscripten.
    2.  Load and run this Wasm module in a Web Worker.
    3.  Pipe the worker's `stdin`/`stdout` to/from `xterm.js`.
    4.  Implement `MEMFS` so the user can `vi test.txt`, save, and `cat test.txt`.
* **OTS:** `xterm.js`, `Emscripten`, `busybox` source.

### Milestone 2: The `gw` Tool & In-Browser Server
* **Goal:** Enable self-contained, client-side web development.
* **Tasks:**
    1.  Build the custom `gw` tool (in Rust or C) with `--tui` and `--cgi` modes. Compile to Wasm and add to the environment.
    2.  Compile `darkhttpd` (or similar) to Wasm.
    3.  Implement the **Service Worker** network intercept.
    4.  Add a "Preview" `iframe` to the Hackbox UI that can successfully request and render content from the in-browser Wasm server.
* **OTS:** `darkhttpd` source, **Service Worker API**.

### Milestone 3: The "Community" Backend
* **Goal:** Allow users to save and share their work.
* **Tasks:**
    1.  Build the backend server (Node.js/PostgreSQL).
    2.  Implement user registration and JWT-based auth.
    3.  Create the `/api/project/deploy` endpoint.
    4.  Add a `deploy` command to the Hackbox (a shell script that zips `~/www` and `POST`s it to the API).
    5.  Implement the boot-up logic: on load, fetch `/api/project/:username` and unzip into `MEMFS`.
* **OTS:** `node-postgres`, `jsonwebtoken`, `fastify`.

### Milestone 4: The "Visitor" Experience
* **Goal:** Allow the public to view and *run* user creations safely.
* **Tasks:**
    1.  Create the public-facing "Loader" page (e.g., `posix.land/~username/`).
    2.  This page loads the *same* Hackbox (M1+M2), but in a "read-only" visitor mode.
    3.  On load, it fetches the target user's project zip and unzips it.
    4.  It *automatically* runs the `darkhttpd.wasm` server.
    5.  It displays the rendered web app to the visitor (in an `iframe` or full-screen). The visitor's browser is now running the user's app, fully sandboxed.

### Milestone 5: Community Features
* **Goal:** Add the "Neocities" social layer.
* **Tasks:**
    1.  Implement a "Fork" button (copies a user's project zip to your own `MEMFS`).
    2.  Create a public feed of "recent deploys."
    3.  Build user profile pages that list their public tools.

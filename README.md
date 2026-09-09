# AgentVerse - MERN Agentic Analytics Platform (MongoDB + Express + React + Node + MCP)

> Production-shaped enterprise analytics platform using the MERN stack, Model Context Protocol (MCP) data boundary, and hierarchical multi-agent AI.

![MERN Architecture](https://img.shields.io/badge/Stack-MERN%20(Mongo%2BExpress%2BReact%2BNode)-10b981)
![MCP Boundary](https://img.shields.io/badge/MCP-Standardized%20Data%20Boundary-0284c7)
![Query Guardian](https://img.shields.io/badge/Security-Query%20Guardian-38bdf8)

---

## 🏗️ MERN Target Architecture

```
                                USER (React UI)
                                       |
                                       v
                           Express API Server (Node.js)
                                       |
                                       v
                             ORCHESTRATOR AGENT
                            (Intent & Hierarchy)
                            /        |        \
                           v         v         v
                       Intent     MCP Schema  Session
                       Planning   Discovery   State
                                     |
                                     v
                           ANALYTICS QUERY AGENT
                          (MERN MongoDB Pipeline)
                                     |
                                     v
                               QUERY GUARDIAN
                       (Validates Read-Only MQL)
                                     |
                                     v
                                MCP SERVER
                            (execute_analytics)
                                     |
                                     v
                             MONGODB DATABASE
                             (mongodb://27017)
                                     |
                                     v
                            QUERY RESULT DATA
                                     |
                                     v
                       INSIGHT + VISUALIZATION AGENT
                         (Evidence Engine & Viz)
                                     |
                                     v
                           DYNAMIC REACT DASHBOARD
```

---

## 🚀 Quick Start Guide

### Prerequisites
- Node.js `v18+` or `v20+`
- Local MongoDB daemon (`mongodb://127.0.0.1:27017`)
- Local Ollama (`llama3.2:3b` or `qwen2.5:3b`)

### 1. Database Seeding
```bash
cd backend
npm run seed
```

### 2. Start Express API Server & MCP Server
```bash
cd backend
npm run dev
```
*Backend runs on `http://localhost:5000`*

### 3. Start React Dashboard UI
```bash
cd frontend
npm run dev
```
*Frontend runs on `http://localhost:3000`*

# MERN Agentic Analytics Architecture

## Overview
This platform implements a hierarchical multi-agent architecture using the MERN stack (MongoDB, Express, React, Node.js) where Model Context Protocol (MCP) serves as the standardized data boundary.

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

## Agent Roles
1. **Orchestrator Agent**: Discovers schema via MCP, classifies user intent, extracts metric parameters, and manages session state.
2. **Analytics Query Agent & Query Guardian**: Converts intent to MongoDB aggregation pipelines, validates read-only security (blocking `$out`, `$merge`, data modification stages), and executes via MCP boundary.
3. **Insight + Visualization Agent**: Computes Month-over-Month evidence deltas and selects dynamic chart configurations (KPI, Line, Bar, Pie, Table).

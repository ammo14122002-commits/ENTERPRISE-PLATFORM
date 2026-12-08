# Reporting & BI

## Required Reports (Company ERP)
Source: 02_Company_ERP_Specification_AR.docx §3 Reports & BI module

| Report | Description | Data Sources |
|---|---|---|
| Lead Conversion | Sources, conversion rates, original sales rep attribution | CRM |
| Contract Value | Total contract values, pipeline | Quotes/Contracts |
| Active/Delayed Projects | Project status, delays | Projects |
| Cost & Profitability | Project cost vs revenue, margins | Finance + Projects |
| Team Productivity | Engineer/team output, stage completion rates | Engineering |
| Purchasing | Project purchases, supplier quotes, approvals | Purchasing |
| Expenses | Categorized expenses, approvals | Finance |
| Collections | Receivables, aging, cash flow | Finance |
| Debts | Payables, aging | Finance |
| SLA | Ticket resolution times, escalation rates | Customer Service |

## Customer-Facing Reports (Customer App)
Source: 01 spec §3 Financial Statements, Cost Transparency
- Invoices, claims, receipts, payments, outstanding balance, transaction history (PDF download).
- Agreed cost breakdown per room/stage: materials, quantities, units, unit price, labor, approved expenses, total/paid/remaining.

## Field Operations Reports
Source: 03 spec §3
- Stage checklists, site reports, photos, quality inspections, rework issues.
- Online operation/retry status (no offline drafts).

## BI Constraints
- Customer sees only contract-defined, customer-visible costs (01 §5, 02 §4).
- Workers see no contract prices, company accounts, profitability (02 §5).
- Egyptian e-invoicing compliance required (02 §4) — review with tax advisor.
- Double-entry accounting with original document linkage and change log (02 §4).

## Open Questions
- Report scheduling/frequency not specified.
- Export formats beyond PDF not specified.
- Dashboard real-time vs batch requirements not specified.
- Data warehouse/analytics stack not specified.
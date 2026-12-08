# Company ERP Analysis

## Purpose
Independent web app managing the finishing company from lead to contracting, execution, purchasing, expenses, accounting, HR, customer service, and reporting. Role-based UI with function- and record-level permissions.

## Roles
Owner/Super Admin, General Manager, Sales Manager/Rep, Customer Service, Engineering Manager, Engineer/Project Manager, Finance/Accountant, HR/Operations, Procurement/Authorized Buyer.

## Modules
Identity & Access Administration, CRM & Sales, Quotations & Contracts, Projects/Properties/Units, Engineering & Quality, Project Purchasing & Expenses, Finance & Accounting, Customer Service, HR & Workforce, Documents & Media, Workflow & Approvals, Notifications, Reports & BI.

## Financial Controls
- Separate contract value, invoices/claims, actual collections, purchases, expenses, payments, actual cost, profit.
- Double-entry accounting with original document linkage and change log.
- Purchase order is not an expense until invoice/accrual and payment per accounting policy.
- Only customer-visible, contract-defined costs shown to customers.
- Egyptian e-invoicing requires review with accountant/tax advisor and approved provider; plain PDF is not automatically compliant.

## Governance
- Unique account per employee; no self-escalation.
- Workers see only assignments, not contract prices/company accounts/profitability.
- Sales reps see assigned customers per company policy; managers see team scope.
- Engineers see assigned units only; engineering managers see department scope.
- Maker-checker separation for sensitive operations.
- All permission/contract/expense/approval changes in Audit Log.
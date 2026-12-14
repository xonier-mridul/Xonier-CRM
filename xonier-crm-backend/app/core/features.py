from app.core.enums import FEATURE_STATUS

FEATURE_DATA = [
    {
        "name": "task feature",
        "sortDescription": "Task management with konban board slide feature and task tracking",
        "description": "provide management for tasks, with have functionality for create task, assign task, create subtask, task tracking",
        "feature_key": "task:feature",
        
        "status": FEATURE_STATUS.ACTIVE.value,
        "system": True
    },
    {
        "name": "CRM feature",
        "sortDescription": "CRM management for Leads, Deals, Quotation and Invoice",
        "description": "provide management for your leads, deals, quotation and invoice, with have functionality for Assign leads to users",
        "feature_key": "crm:feature",
        
        "status": FEATURE_STATUS.ACTIVE.value,
        "system": True
    },
    {
        "name": "Telecom feature",
        "sortDescription": "Provide feature for SMS, WhatsApp, Mail and Phone calls with all records",
        "description": "Here you can use in software calling, sms, mail and whatsapp message feature and fully managed by software",
        "feature_key": "telecom:feature",
        
        "status": FEATURE_STATUS.ACTIVE.value,
        "system": True
    },

    {
        "name": "chat feature",
        "sortDescription": "Provide feature for chat with medial file transaction and history management",
        "description": "Provide feature for chat with medial file transaction and history management",
        "feature_key": "chat:feature",
        
        "status": FEATURE_STATUS.ACTIVE.value,
        "system": True
    },
    {
        "name": "calender feature",
        "sortDescription": "Provide feature for calender",
        "description": "Provide feature for calender",
        "feature_key": "calender:feature",
        
        "status": FEATURE_STATUS.ACTIVE.value,
        "system": True
    },
    {
        "name": "notes feature",
        "sortDescription": "Provide feature for notes",
        "description": "Provide feature for notes",
        "feature_key": "notes:feature",
        
        "status": FEATURE_STATUS.ACTIVE.value,
        "system": True
    },
    {
        "name": "sales feature",
        "sortDescription": "Provide feature for sales",
        "description": "Provide feature for sales",
        "feature_key": "sales:feature",
        
        "status": FEATURE_STATUS.ACTIVE.value,
        "system": True
    },
    {
        "name": "Referral & Partner Program",
        "sortDescription": "Multi-tenant partner portal, referral tracking links, ownership locks, and commission payouts",
        "description": "Enables an isolated external Partner Portal, referral tracking codes/links, phone deduplication & lead locks, open pool routing, configurable commission plans, partner tiers, and payout ledger workflows",
        "feature_key": "referral:feature",
        "status": FEATURE_STATUS.ACTIVE.value,
        "system": True
    },

]
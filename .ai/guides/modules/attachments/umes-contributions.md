# attachments — UMES contributions

[Back to module index](index.md)

## UMES contributions

| ID | Kind | Target | Phase / operations | Contract | Resolution | Source |
|---|---|---|---|---|---|---|
| ai:attachments.get_document_sections | specialized-registry | attachments.get_document_sections | — | registry=ai; registryId=attachments.get_document_sections; specialistRoute=aiTools | fact-ref | [ai-tools.ts](../../../../node_modules/@open-mercato/core/src/modules/attachments/ai-tools.ts) |
| search:attachments:attachment_document_section | specialized-registry | attachments:attachment_document_section | — | registry=search; registryId=attachments:attachment_document_section; specialistRoute=search | fact-ref | [search.ts](../../../../node_modules/@open-mercato/core/src/modules/attachments/search.ts) |
| attachments:enqueue-structure-extraction | subscriber | attachments.attachment.created | async-delivery | event=attachments.attachment.created; persistent=true; subscriberId=attachments:enqueue-structure-extraction; sync=false | fact-ref | [subscribers/enqueue-structure-extraction.ts](../../../../node_modules/@open-mercato/core/src/modules/attachments/subscribers/enqueue-structure-extraction.ts) |

<!-- end module facts section: attachments/umes-contributions -->

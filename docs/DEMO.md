# SlotSwitch demonstration

## Recording plan

Record one browser walkthrough lasting about 110 seconds. No camera, new wallet signatures or new clinic are needed. Use the existing replay and committed receipt. The narration explicitly identifies the synthetic rehearsal and the recorded approvals.

Open these pages before recording and allow their reads to finish:

1. https://slotswitch.dolepee.com
2. https://slotswitch.dolepee.com/example?scenario=clinic-10
3. https://slotswitch.dolepee.com/v4/clinic/10/proposal/1

On the receipt page, open **Shared recovery status** in another tab. This produces the current status link with the correct encoded clinic and proposal references. Keep the receipt tab available. Use a clean browser window at a comfortable text size. Hide notifications. A wallet connection is unnecessary for this walkthrough.

The prepared [voiceover text](demo-voiceover.txt) and [SRT captions](demo-captions.srt) follow this shot list. Caption times are a starting point; align them to the actual recording before upload.

## Shot list and spoken script

The spoken text below is also suitable for captions. Each sentence can be a separate caption. Aim for a calm pace. The timings are targets, not required cuts.

| Time | Screen action | Spoken text |
| --- | --- | --- |
| 0 to 12 seconds | Show the home heading and the four booking result card. | "A mentor clinic is fully booked. Four teams need another time, but no pair can swap. SlotSwitch finds an exchange they can all approve." |
| 12 to 27 seconds | Open the Clinic #10 replay. Show **Requests matched**, with four for SlotSwitch and zero for two team swaps. Keep the synthetic booking label visible. | "This is a synthetic twelve booking rehearsal recorded on Onyx testnet. The availability supports one four team rotation. Pairwise swaps match none of the four requests." |
| 27 to 43 seconds | In **Edit availability**, keep Team 1 selected and uncheck Team 2's time. Pause on the zero result and missing suggested exchange. Click **Reset sample**. | "Remove Team Two's time from Team One's availability and the exchange disappears. Restore it and all four can move. These edits affect only the replay in my browser." |
| 43 to 62 seconds | Click **Open confirmed Onyx receipt**. Show **Bookings updated** and the four before and after assignments. | "Here is the actual recorded settlement. Each team approved its exact replacement. The final approval moved all four bookings in one transaction. The other eight appointments stayed unchanged." |
| 62 to 80 seconds | Scroll to **Approval history**. Show the four steps and **View settlement transaction**. Keep the page visible rather than spending time on raw RPC output. | "These are links to the committed approvals, not new signatures being performed in this recording. The original bookings held through the first three approvals. The fourth approval completed the exchange." |
| 80 to 99 seconds | Open the preloaded **Shared recovery status** tab. Show **Settled**, both desk rosters and their common block reference. | "Both desks read their updated rosters from the same committed block. Each desk controls its own appointments, and every affected team authorizes its move." |
| 99 to 112 seconds | Return to the home page or leave both rosters visible. | "SlotSwitch is for desks that agree to honor this shared roster. The public app, realm and source are available now. Independent clinic adoption is still to be tested." |

## Keep the recording simple

Use a single take with the prepared tabs. A minor pause while changing tabs is fine. If speaking during the recording is difficult, capture the same silent walkthrough once and add the spoken text as a voiceover or captions afterward. A plain screen recording is sufficient.

The score change from four to zero is a local calculation over the recorded inputs. The receipt and status pages read committed Onyx state. Preserve this distinction in captions and narration.

Do not act out a wallet approval on the settled proposal, present the replay as a new transaction, or describe synthetic team accounts as independent customers. If an RPC read fails, retry and record once the page has confirmed data. Do not cover an outage message with a success caption.

## Optional longer explanation

If a separate question asks why this needs Gno, use:

"A coordinator who can edit both calendars can apply a schedule centrally. SlotSwitch is for desks that want separate control of their appointments, each participant's exact approval and a shared committed roster. Gno checks the exchange and records its result."

The ninety to one hundred twenty second range is a recommended format for this entry, not an asserted hackathon rule.

## Upload checklist

1. Watch the final file once with sound and once with captions only.
2. Check that the synthetic rehearsal label is readable and the four to zero result can be seen.
3. Check that the receipt shows Clinic #10 and proposal #1, and the approval section is legible.
4. Upload the video and open its real URL in a signed out window.
5. Put that URL in DoraHacks and update the public README if desired. The materials do not assume that a video has already been uploaded.

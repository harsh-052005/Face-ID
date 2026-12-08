# Face ID

Created by [Harsh Sinha](https://github.com/harsh-052005).

Face ID is a single-device attendance app. A person enrolls once using a webcam, then checks in by facing the camera and selecting **Mark attendance**. Each successful check-in creates a timestamped record.

## Run locally

From the repository root, start the app with Python 3.

```sh
python3 -m http.server 8741 --bind 127.0.0.1 --directory attendance/dist
```

Open [Face ID on localhost](http://127.0.0.1:8741/) in a browser with camera access. The project includes the recognition library and model weights, so the app needs no build step or external model download.

## Enrollment and attendance

1. Open **Enrollment database**, enter a name and student or staff ID, and confirm consent.
2. Start the camera, face it alone in good light, and select **Save face template**. The app assigns a unique Face ID.
3. Open **Attendance register** and select **Mark attendance** for each check-in. Multiple check-ins per person are supported.
4. To correct an entry, select **Delete** beside its timestamp and confirm. Other check-ins and the enrolled profile are preserved.

## Storage and privacy

Face matching runs in the browser. IndexedDB holds two separate collections. The enrollment collection contains the name, student or staff ID, generated Face ID, and numeric face descriptor. The check-in collection contains a record ID, name, student or staff ID, and timestamp. The app processes camera frames in memory.

Use the same browser profile and address to reopen existing records. A different device, profile, or site address has separate storage. Clearing the site's browser data removes all local profiles and check-ins.

## Operating limits

Use a supervised station. Anyone with access to the browser profile can view enrollment details and delete check-ins. Face matching can make mistakes, and a photograph can pass because the app has no liveness check. Review disputed attendance with the person involved.

## Verification

For a local smoke test, use a consenting test participant in a fresh browser profile. Enroll once, check in twice, then delete one check-in. Refresh the page and verify that the enrollment and the other check-in remain. The project has no independent biometric accuracy or security certification.

## Third-party software

The bundled recognition library and model assets come from [face-api.js 0.22.2](https://github.com/justadudewhohacks/face-api.js/tree/0.22.2). The [upstream license](attendance/dist/LICENSE-face-api.txt) accompanies the distribution.

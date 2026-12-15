"""Unit tests for Smart Campus Assistant Lambda business logic."""

from __future__ import annotations

import base64
from decimal import Decimal
import io
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import app  # noqa: E402


class SmartCampusAppTests(unittest.TestCase):
    def setUp(self) -> None:
        os.environ["TICKETS_TABLE_NAME"] = "TestTicketsTable"
        os.environ["MEDIA_BUCKET_NAME"] = "test-media-bucket"
        os.environ["ADMIN_PASSCODE"] = "test-passcode-123"
        os.environ.pop("GEMINI_API_KEY", None)

    def test_sample_prompt_classifications(self) -> None:
        samples = [
            (
                "There is a broken light in Block A, 2nd floor.",
                [],
                "Electrical",
                "Block A, 2nd Floor",
                "Medium",
            ),
            (
                "Water leakage near the 3rd floor washroom corridor.",
                [{"name": "Water", "confidence": Decimal("91.5")}],
                "Plumbing",
                "3rd Floor, Washroom Corridor",
                "High",
            ),
            (
                "Hostel Wi-Fi router not working in Room 204.",
                [{"name": "Router", "confidence": Decimal("88.0")}],
                "IT/Wi-Fi",
                "Hostel, Room 204",
                "Medium",
            ),
            (
                "Broken wooden chair and cracked window in Lab 3.",
                [{"name": "Furniture", "confidence": Decimal("92.0")}],
                "Infrastructure",
                "Lab 3",
                "Medium",
            ),
            (
                "Found a black backpack left in Library 1st floor.",
                [{"name": "Backpack", "confidence": Decimal("90.0")}],
                "Lost & Found",
                "Library, 1st Floor",
                "Low",
            ),
            (
                "Garbage bin is full and smelling near Cafeteria.",
                [],
                "Cleanliness",
                "Cafeteria",
                "Low",
            ),
        ]
        for msg, labels, expected_cat, expected_loc, expected_pri in samples:
            res = app.classify_with_rules(msg, labels, "Alex", "TKT-1001")
            self.assertEqual(res["category"], expected_cat)
            self.assertEqual(res["location"], expected_loc)
            self.assertEqual(res["priority"], expected_pri)
            self.assertEqual(res["classifier_source"], "rule-based")
            self.assertIn("TKT-1001", res["reply_message"])

    def test_student_roll_no_and_admin_auth_flow(self) -> None:
        stored_items: dict[str, dict] = {}
        polly_calls: list[dict] = []

        mock_table = MagicMock()
        mock_table.meta.client.exceptions.ConditionalCheckFailedException = type(
            "ConditionalCheckFailedException", (Exception,), {}
        )

        def put_item(**kwargs):
            item = kwargs["Item"]
            stored_items[item["ticketId"]] = dict(item)

        def get_item(**kwargs):
            tid = kwargs["Key"]["ticketId"]
            return {"Item": dict(stored_items[tid])} if tid in stored_items else {}

        def scan(**kwargs):
            return {"Items": list(stored_items.values())}

        def update_item(**kwargs):
            tid = kwargs["Key"]["ticketId"]
            if tid not in stored_items:
                raise mock_table.meta.client.exceptions.ConditionalCheckFailedException()
            vals = kwargs["ExpressionAttributeValues"]
            if ":status" in vals:
                stored_items[tid]["status"] = vals[":status"]
            if ":assignedTo" in vals:
                stored_items[tid]["assignedTo"] = vals[":assignedTo"]
            if ":resolutionNote" in vals:
                stored_items[tid]["resolutionNote"] = vals[":resolutionNote"]
            if ":resolutionImageKey" in vals:
                stored_items[tid]["resolutionImageKey"] = vals[":resolutionImageKey"]
            if ":replyMessage" in vals:
                stored_items[tid]["replyMessage"] = vals[":replyMessage"]
            if ":language" in vals:
                stored_items[tid]["language"] = vals[":language"]
            if ":voiceId" in vals:
                stored_items[tid]["voiceId"] = vals[":voiceId"]
            if ":newLogEntry" in vals:
                stored_items[tid]["activityLog"] = stored_items[tid].get("activityLog", []) + vals[":newLogEntry"]
            stored_items[tid]["updatedAt"] = vals[":updatedAt"]
            return {"Attributes": dict(stored_items[tid])}

        mock_table.put_item.side_effect = put_item
        mock_table.get_item.side_effect = get_item
        mock_table.scan.side_effect = scan
        mock_table.update_item.side_effect = update_item

        mock_s3 = MagicMock()
        mock_s3.generate_presigned_url.side_effect = (
            lambda op, Params, ExpiresIn: f"https://{Params['Bucket']}.s3.ap-southeast-2.amazonaws.com/{Params['Key']}?op={op}"
        )

        mock_rek = MagicMock()
        mock_rek.detect_labels.return_value = {
            "Labels": [{"Name": "Lighting", "Confidence": 93.45}]
        }

        def synth(**kwargs):
            polly_calls.append(kwargs)
            return {"AudioStream": io.BytesIO(b"ID3mp3data")}

        mock_polly = MagicMock()
        mock_polly.synthesize_speech.side_effect = synth

        fake_clients = {
            "dynamodb_table": mock_table,
            "s3": mock_s3,
            "rekognition": mock_rek,
            "polly": mock_polly,
        }

        with patch.object(app, "_get_clients", return_value=fake_clients):
            # 1. Missing Roll No. on Web Portal rejected with 400
            missing_roll = app.lambda_handler(
                {
                    "httpMethod": "POST",
                    "resource": "/tickets",
                    "body": json.dumps({"message": "Light broken in Block A", "studentName": "Priya"}),
                },
                None,
            )
            self.assertEqual(missing_roll["statusCode"], 400)

            # 2. Valid Web Portal ticket with Roll No. + Hinglish voice
            create_resp = app.lambda_handler(
                {
                    "httpMethod": "POST",
                    "resource": "/tickets",
                    "body": json.dumps(
                        {
                            "message": "Broken light in Block A, 2nd floor.",
                            "studentName": "Priya",
                            "rollNo": " 23cse042 ",
                            "department": "CSE",
                            "language": "hi",
                        }
                    ),
                },
                None,
            )
            self.assertEqual(create_resp["statusCode"], 201)
            created = json.loads(create_resp["body"])
            tid = created["ticketId"]
            self.assertEqual(created["rollNo"], "23CSE042")
            self.assertEqual(created["department"], "CSE")
            self.assertEqual(created["voiceId"], "Kajal")
            self.assertIn("Hello Priya, ticket", created["replyMessage"])

            # 3. Query by rollNo returns matching student ticket
            list_by_roll = app.lambda_handler(
                {
                    "httpMethod": "GET",
                    "resource": "/tickets",
                    "queryStringParameters": {"rollNo": "23cse042"},
                },
                None,
            )
            self.assertEqual(list_by_roll["statusCode"], 200)
            self.assertEqual(json.loads(list_by_roll["body"])["count"], 1)

            # 4. Student can switch voice via POST /tickets/{id}/voice without admin auth
            voice_resp = app.lambda_handler(
                {
                    "httpMethod": "POST",
                    "resource": "/tickets/{ticketId}/voice",
                    "pathParameters": {"ticketId": tid},
                    "body": json.dumps({"voiceLanguage": "en"}),
                },
                None,
            )
            self.assertEqual(voice_resp["statusCode"], 200)
            self.assertEqual(json.loads(voice_resp["body"])["voiceId"], "Joanna")

            # 5. Unauthenticated PATCH & resolution presign are blocked (401)
            unauth_patch = app.lambda_handler(
                {
                    "httpMethod": "PATCH",
                    "resource": "/tickets/{ticketId}",
                    "pathParameters": {"ticketId": tid},
                    "body": json.dumps({"status": "Resolved"}),
                },
                None,
            )
            self.assertEqual(unauth_patch["statusCode"], 401)

            unauth_presign = app.lambda_handler(
                {
                    "httpMethod": "POST",
                    "resource": "/uploads/presign",
                    "body": json.dumps({"contentType": "image/jpeg", "purpose": "resolution"}),
                },
                None,
            )
            self.assertEqual(unauth_presign["statusCode"], 401)

            # 6. Admin login rejects bad passcode, accepts valid passcode
            bad_login = app.lambda_handler(
                {
                    "httpMethod": "POST",
                    "resource": "/admin/login",
                    "body": json.dumps({"passcode": "wrong"}),
                },
                None,
            )
            self.assertEqual(bad_login["statusCode"], 401)

            good_login = app.lambda_handler(
                {
                    "httpMethod": "POST",
                    "resource": "/admin/login",
                    "body": json.dumps({"passcode": "test-passcode-123"}),
                },
                None,
            )
            self.assertEqual(good_login["statusCode"], 200)
            token = json.loads(good_login["body"])["token"]

            # 7. Authenticated admin can presign resolution photo & PATCH ticket
            auth_headers = {"Authorization": f"Bearer {token}"}
            res_presign = app.lambda_handler(
                {
                    "httpMethod": "POST",
                    "resource": "/uploads/presign",
                    "headers": auth_headers,
                    "body": json.dumps({"contentType": "image/jpeg", "purpose": "resolution", "ticketId": tid}),
                },
                None,
            )
            self.assertEqual(res_presign["statusCode"], 200)
            res_key = json.loads(res_presign["body"])["imageKey"]

            auth_patch = app.lambda_handler(
                {
                    "httpMethod": "PATCH",
                    "resource": "/tickets/{ticketId}",
                    "headers": auth_headers,
                    "pathParameters": {"ticketId": tid},
                    "body": json.dumps(
                        {
                            "status": "Resolved",
                            "assignedTo": "Team Electrical-1",
                            "resolutionNote": "Replaced LED fixture",
                            "resolutionImageKey": res_key,
                        }
                    ),
                },
                None,
            )
            self.assertEqual(auth_patch["statusCode"], 200)
            updated = json.loads(auth_patch["body"])
            self.assertEqual(updated["status"], "Resolved")
            self.assertEqual(len(updated["activityLog"]), 2)

            # 8. Webhook route does not force rollNo
            png_b64 = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\nfake").decode("ascii")
            webhook_resp = app.lambda_handler(
                {
                    "httpMethod": "POST",
                    "resource": "/webhook",
                    "body": json.dumps({"text": "Water leak in Lab 2", "senderName": "Ravi", "imageBase64": png_b64}),
                },
                None,
            )
            self.assertEqual(webhook_resp["statusCode"], 201)

    def test_rejects_invalid_image_key(self) -> None:
        resp = app.lambda_handler(
            {
                "httpMethod": "POST",
                "resource": "/uploads/analyze",
                "body": json.dumps({"imageKey": "../../etc/passwd"}),
            },
            None,
        )
        self.assertEqual(resp["statusCode"], 400)


if __name__ == "__main__":
    unittest.main()

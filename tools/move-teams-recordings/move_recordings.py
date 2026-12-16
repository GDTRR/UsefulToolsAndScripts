# /// script
# requires-python = ">=3.11"
# dependencies = [
#     "msal",
#     "requests",
# ]
# ///

from urllib.parse import quote
import msal
import requests


CLIENT_ID = "ab9b8c07-8f02-4f72-87fa-80105867a763"  # OneDrive Sync Engine
SCOPES = ["https://enruio-my.sharepoint.com/AllSites.Write"]


AUTHORITY = "https://login.microsoftonline.com/organizations"
TENANT_HOST = "https://enruio-my.sharepoint.com"
SITE_PATH = "/personal/raja_guna_enru_io"
#SCOPES = [f"{TENANT_HOST}/AllSites.Write"]

SOURCE_DIR = f"{SITE_PATH}/Documents/Recordings"
TARGET_DIR = (
    f"{SITE_PATH}/Documents/FABRIC-MTC-EAI-DOCUMENTS/Meeting-Recordings-MTC-Fabric"
)

FILES = [
    "Fabric Integrations - Walkthough - Review-20261113_093634-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261112_090311-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261111_093058-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261106_203234-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261106_170807-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261105_204030-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261104_093646-Meeting Recording.mp4",
    "Sync up-20261103_221747-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261030_094455-Meeting Recording.mp4",
    "Fabric MTC-20261029_231239-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261029_091028-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261028_090928-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261027_100914-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261023_093639-Meeting Recording.mp4",
    "MTC Issues-20261021_213437-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261021_090636-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261016_081732-Meeting Recording 1.mp4",
    "Fabric Integrations - Walkthough - Review-20261016_081732-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261015_082757-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261009_073151-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261008_200727-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261007_100906-Meeting Recording.mp4",
    "Fabric Integrations - Walkthough - Review-20261006_194517-Meeting Recording.mp4",
    "Fabric - MTC Integration-20260918_231744-Meeting Recording.mp4",
    "Fabric - MTC Integration-20260909_095713-Meeting Recording.mp4",
    "Fabric - MTC Integration-20260901_181557-Meeting Recording.mp4",
]

API_BASE = f"{TENANT_HOST}{SITE_PATH}/_api/web"


def get_access_token() -> str:
  app = msal.PublicClientApplication(CLIENT_ID, authority=AUTHORITY)
  result = app.acquire_token_interactive(scopes=SCOPES)
  if "access_token" not in result:
    raise RuntimeError(
        f"Authentication failed: {result.get('error_description', result)}"
    )
  return result["access_token"]


def file_exists(server_relative_path: str, headers: dict) -> bool:
  encoded = quote(server_relative_path)
  url = (
      f"{API_BASE}/GetFileByServerRelativePath(decodedurl=@p)?@p='{encoded}'"
  )
  resp = requests.get(url, headers=headers)
  return resp.status_code == 200


def main():
  token = get_access_token()
  headers = {
      "Authorization": f"Bearer {token}",
      "Accept": "application/json;odata=nometadata",
  }

  for filename in FILES:
    src_path = f"{SOURCE_DIR}/{filename}"
    dst_path = f"{TARGET_DIR}/{filename}"

    if file_exists(src_path, headers):
      move_url = (
          f"{API_BASE}/GetFileByServerRelativePath(decodedurl=@src)"
          f"/moveto(newpath=@dst,flags=0)"
          f"?@src='{quote(src_path)}'&@dst='{quote(dst_path)}'"
      )
      resp = requests.post(move_url, headers=headers)
      if resp.status_code in (200, 204):
        print(f"[MOVED] {filename}")
      else:
        print(f"[FAILED] {filename} -> {resp.status_code}: {resp.text}")
    elif file_exists(dst_path, headers):
      print(f"[SKIPPED - ALREADY IN TARGET] {filename}")
    else:
      print(f"[SKIPPED - NOT FOUND] {filename}")


if __name__ == "__main__":
  main()

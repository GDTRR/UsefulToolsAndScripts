# Useful Tools and Scripts

Independent tools live in `tools/`. Each tool manages its own dependencies
and documents its own setup and usage.

| Tool | Description | Environment |
| --- | --- | --- |
| [SendMail](tools/SendMail/) | Send email using PowerShell or Bash. | PowerShell or Bash |
| [Fabric connection access](tools/fabric-connection-access/) | Add a user to selected Fabric gateway connections. | Node.js and Fabric CLI |
| [Fabric metadata connection](tools/fabric-metadata-connection/) | Create a shareable SQL endpoint metadata connection. | Node.js and Fabric CLI |
| [Move Teams recordings](tools/move-teams-recordings/) | Move selected recordings in SharePoint. | Python |
| [Python starter](tools/python-starter/) | Minimal Python project scaffold. | Python and uv |

New tools can use their own language, interface, and dependency manager,
including npm, uv, or conda, without changing the other tools.

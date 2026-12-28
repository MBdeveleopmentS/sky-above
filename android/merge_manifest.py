"""Adds an edition's permissions and components to the main manifest, as Gradle's merger would. Usage: merge_manifest.py <main, changed in place> <addition>"""
import re, sys
main, add = (open(p, encoding="utf-8").read() for p in sys.argv[1:3])
perms = "".join("    %s\n" % m for m in re.findall(r"<uses-permission [^>]*/>", add))
app = re.search(r"<application>(.*?)</application>", add, re.S)[1]
main = main.replace("    <uses-feature", perms + "    <uses-feature", 1).replace("    </application>", app + "</application>", 1)
open(sys.argv[1], "w", encoding="utf-8").write(main)

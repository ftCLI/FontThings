sw_vers
see() { osascript -l JavaScript probe/families.js "IBM Plex Sans" "Source Sans 3"; }
mkdir -p /tmp/f; cp tests/fixtures/fonts/IBMPlexSans-Bold.ttf tests/fixtures/fonts/SourceSans3-Regular.otf /tmp/f
echo "before: $(see)"
mkfifo /tmp/in; osascript -l JavaScript probe/try_activate_mac.js /tmp/f < /tmp/in > /tmp/out 2>&1 &
exec 3>/tmp/in; sleep 8; cat /tmp/out; echo "active: $(see)"
echo >&3; exec 3>&-; sleep 5; cat /tmp/out; echo "after: $(see)"
echo "--- python"
F=/tmp/f/IBMPlexSans-Bold.ttf
python3 probe/mac_ctypes.py on $F; sleep 2; echo "process ended, active: $(see)"
python3 probe/mac_ctypes.py off $F; sleep 2; echo "after: $(see)"

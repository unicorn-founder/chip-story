#!/bin/bash

curl -s -F "image=@stack.png" -F "eventId=81987131-56b7-48ba-956f-a5132caceeff" \
  "http://localhost:3000/api/chips/count/test?debug=1" > out.json
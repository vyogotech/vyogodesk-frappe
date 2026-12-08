import './index.css';
import { createFrappeApp } from 'vyogodesk-frappe';
import { starterExtension } from './extension';

void createFrappeApp({
  extensions: [starterExtension],
});
